import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { Flag } from "@/lib/generation/commitments";
import type { Term } from "@/lib/generation/sections";
import type { Source } from "@/lib/generation/sources";
import type { Material } from "./materials-panel";
import type { Delivery } from "./delivery-panel";
import { reasonFor } from "@/lib/email/delivery";
import { readStoredIntake, type StoredIntake } from "@/lib/intake/stored";
import type { FieldScreenings } from "@/lib/screening/advice";
import type { Findings } from "@/lib/screening/screen";
import { createUserClient } from "@/lib/supabase/server";
import { changedItems, describeChange } from "@/lib/versions";

export type HistoryItem = { id: number; action: string; details: Record<string, unknown>; created_at: string; actor_id: string | null };

/** A badly formed address gets the same answer as a proposal that is missing or not yours. */
export function readProposalId(id: string): string {
  const parsed = z.uuid().safeParse(id);
  return parsed.success ? parsed.data : notFound();
}

/** The latest version of the signed-in person's own proposal. Row-level security returns nothing for anyone else's. */
export async function getOwnProposal(id: string) {
  const supabase = await createUserClient();
  const proposal = await supabase.from("proposals").select("id, status, current_version, updated_at").eq("id", id).maybeSingle();
  if (proposal.error) throw new Error("Could not load the proposal");
  if (!proposal.data) return null;
  const version = await supabase.from("proposal_versions").select("id, intake, sections, flags, commercial_terms, sources, change_kind, content_hash")
    .eq("proposal_id", id).eq("version_number", proposal.data.current_version).single();
  if (version.error) throw new Error("Could not load the proposal version");
  return {
    ...proposal.data, ...readText(version.data), intake: readStoredIntake(version.data.intake),
    versionId: version.data.id as string,
    contentHash: version.data.content_hash as string,
    // The written parts may no longer match details that were edited afterwards.
    detailsChanged: version.data.change_kind === "intake",
  };
}

/** What an approver may see: submitted versions only, newest first (see finding F6). */
export async function getSubmissions(id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("approval_queue").select("request_id, version_id, version_number, status, submitted_at")
    .eq("proposal_id", id).order("version_number", { ascending: false });
  if (error) throw new Error("Could not load submissions");
  return data;
}

export async function getSubmittedContent(versionId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("proposal_versions").select("intake, sections, flags, commercial_terms, sources, content_hash").eq("id", versionId).single();
  if (error) throw new Error("Could not load the submitted version");
  return { ...readText(data), intake: readStoredIntake(data.intake), contentHash: data.content_hash as string };
}

function readText({ sections, flags, commercial_terms, sources }: { sections: unknown; flags: unknown; commercial_terms: unknown; sources: unknown }) {
  const text = (sections ?? {}) as Record<string, string>;
  return { sections: text, flags: (flags ?? []) as Flag[], terms: (commercial_terms ?? []) as Term[], sources: (sources ?? []) as Source[], hasText: Object.keys(text).length > 0 };
}

/** The newest actions. Row-level security limits an approver to actions on submitted versions. */
export async function getHistory(id: string): Promise<(HistoryItem & { actor: string })[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("audit_events").select("id, action, details, created_at, actor_id")
    .eq("proposal_id", id).order("id", { ascending: false }).limit(50);
  if (error) throw new Error("Could not load the history");
  const people = await supabase.from("profiles").select("id, full_name").in("id", [...new Set(data.flatMap((item) => item.actor_id ?? []))]);
  if (people.error) throw new Error("Could not load names");
  const names = new Map(people.data.map((person) => [person.id, person.full_name as string]));
  // No actor means the email provider or the scheduled task did it.
  return data.map((item) => ({ ...item, actor: item.actor_id ? names.get(item.actor_id) ?? "Unknown user" : "Recorded automatically" }));
}

export type VersionSummary = {
  number: number;
  savedAt: string;
  author: string;
  description: string;
  /** What differs from the version before. Owners only: approvers may not have that version. */
  changed: string[];
  /** The approval status, for a version that was submitted. */
  approval: string | null;
  intake: StoredIntake;
  sections: Record<string, string>;
  flags: Flag[];
  terms: Term[];
  sources: Source[];
  hasText: boolean;
};

/**
 * The versions the signed-in person may see, newest first. The owner gets every version.
 * An approver gets submitted versions only, and learns nothing about later ones (finding F6).
 * Null means there is nothing to show them.
 */
export async function getVersions(id: string, isApprover: boolean) {
  const supabase = await createUserClient();
  const proposal = await supabase.from("proposals").select("current_version, company_name, status").eq("id", id).maybeSingle();
  if (proposal.error) throw new Error("Could not load the proposal");
  const owned = proposal.data;
  if (!owned && !isApprover) return null;

  const submissions = await getSubmissions(id);
  if (!owned && submissions.length === 0) return null;

  let query = supabase.from("proposal_versions")
    .select("id, version_number, change_kind, created_at, intake, sections, commercial_terms, flags, sources, author:profiles(full_name)")
    .eq("proposal_id", id).order("version_number", { ascending: false });
  // Row-level security already limits an approver. Asking only for submissions states it here too.
  if (!owned) query = query.in("id", submissions.map((item) => item.version_id));
  const versions = await query;
  if (versions.error) throw new Error("Could not load the versions");

  const restores = await supabase.from("audit_events").select("version_id, details").eq("proposal_id", id).eq("action", "version.restored");
  if (restores.error) throw new Error("Could not load the history");
  const restoredFrom = new Map(restores.data.map((item) => [item.version_id as string, Number(item.details.source_version)]));

  const list: VersionSummary[] = versions.data.map((version, index) => {
    const previous = versions.data[index + 1];
    const author = version.author as unknown as { full_name: string } | null;
    return {
      number: version.version_number,
      savedAt: version.created_at,
      author: author?.full_name ?? "Unknown user",
      description: describeChange(version.version_number, version.change_kind, restoredFrom.get(version.id)),
      changed: owned && previous ? changedItems(previous, version) : [],
      approval: submissions.find((item) => item.version_id === version.id)?.status ?? null,
      intake: readStoredIntake(version.intake),
      ...readText(version),
    };
  });
  return { current: owned?.current_version ?? null, company: owned?.company_name ?? list[0]!.intake.company_name, status: owned?.status ?? null, versions: list };
}

/** The files added to the owner's proposal that are still in use. Row-level security hides them from everyone else. */
export async function getMaterials(id: string, sources: Source[]): Promise<Material[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("materials").select("id, filename, file_type, size_bytes, status, error_code, char_count")
    .eq("proposal_id", id).is("removed_at", null).order("created_at").order("id");
  if (error) throw new Error("Could not load the supporting files");
  return data.map((row) => ({
    id: row.id, filename: row.filename, fileType: row.file_type, size: row.size_bytes, status: row.status,
    errorCode: row.error_code, characters: row.char_count,
    use: sources.some((source) => source.type === "quote" && source.material_id === row.id && source.verified) ? "quoted"
      : sources.some((source) => source.type === "sent" && source.material_id === row.id) ? "sent" : "unused",
  }));
}

/** Every submission and what was decided, newest first. Approvers see those sent to review. */
export async function getDecisions(id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("approval_requests")
    .select("id, version_id, content_hash, status, comment, submitted_at, decided_at, files_hash, compared_files, files_compared_at, withdrawn_at, withdrawal_reason, approver:profiles!approval_requests_approver_id_fkey(full_name), withdrawer:profiles!approval_requests_withdrawn_by_fkey(full_name), version:proposal_versions!inner(version_number, proposal_id)")
    .eq("version.proposal_id", id).order("submitted_at", { ascending: false });
  if (error) throw new Error("Could not load the decisions");
  return data.map((row) => ({
    requestId: row.id as string, versionId: row.version_id as string, status: row.status as string, comment: row.comment as string | null,
    decidedAt: row.decided_at as string | null, contentHash: row.content_hash as string,
    /** The files that the salesperson confirmed comparing. Null on a submission from before that was recorded. */
    filesHash: row.files_hash as string | null, comparedAt: row.files_compared_at as string | null,
    comparedFiles: (row.compared_files ?? []) as { id: string; filename: string; status: string }[],
    withdrawnAt: row.withdrawn_at as string | null, withdrawalReason: row.withdrawal_reason as string | null,
    withdrawnBy: (row.withdrawer as unknown as { full_name: string } | null)?.full_name ?? null,
    approver: (row.approver as unknown as { full_name: string } | null)?.full_name ?? null,
    version: (row.version as unknown as { version_number: number }).version_number,
  }));
}

export async function getDocuments(id: string) {
  const supabase = await createUserClient();
  const [exports, links] = await Promise.all([
    supabase.from("exports").select("id, version_id, status, created_at, version:proposal_versions(version_number)").eq("proposal_id", id).order("created_at", { ascending: false }),
    supabase.from("client_links").select("id, export_id, created_at, expires_at, revoked_at").eq("proposal_id", id).order("created_at", { ascending: false }),
  ]);
  if (exports.error || links.error) throw new Error("Could not load the documents");
  return exports.data.map((row) => ({
    id: row.id as string, versionId: row.version_id as string, status: row.status as "generating" | "ready" | "failed",
    version: (row.version as unknown as { version_number: number }).version_number,
    links: links.data.filter((link) => link.export_id === row.id).map((link) => ({
      id: link.id as string, createdAt: link.created_at as string, expiresAt: link.expires_at as string,
      state: link.revoked_at ? "revoked" as const : Date.parse(link.expires_at) <= Date.now() ? "expired" as const : "active" as const,
    })),
  }));
}

/** Every email of this proposal, newest first. Row-level security limits who sees them. */
export async function getDeliveries(id: string): Promise<(Delivery & { exportId: string; versionId: string })[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("deliveries")
    .select("id, export_id, version_id, recipient, status, attach_pdf, attempts, pdf_sha256, error_code, provider_id, first_attempt_at, last_attempt_at, lease_until, status_at, resolved_note, version:proposal_versions(version_number)")
    .eq("proposal_id", id).order("created_at", { ascending: false });
  if (error) throw new Error("Could not load the deliveries");
  const now = Date.now();
  return data.map((row) => {
    // A send whose request died is unknown, whether or not the daily task has noted it yet.
    const status = row.status === "sending" && Date.parse(row.lease_until) < now ? "unknown" : row.status;
    const retryClosed = Date.parse(row.first_attempt_at) <= now - 23 * 3_600_000;
    return {
      id: row.id, exportId: row.export_id, versionId: row.version_id, recipient: row.recipient, status, attached: row.attach_pdf, attempts: row.attempts,
      sha256: row.pdf_sha256, reason: ["failed", "unknown"].includes(status) ? reasonFor(row.error_code) : null, reference: row.provider_id,
      lastAttempt: row.last_attempt_at, statusAt: row.status_at, note: row.resolved_note,
      version: (row.version as unknown as { version_number: number }).version_number,
      canRetry: status === "unknown" && !retryClosed, retryClosed,
    };
  });
}

/** The check of meaning for the details exactly as they are now. Null when they have not been checked, or it could not be read: the server asks again before it uses them. */
export async function getScreening(id: string): Promise<{ fields: FieldScreenings; findings: Findings } | null> {
  const { data, error } = await (await createUserClient()).rpc("current_screening", { p_proposal_id: id });
  const found = error ? undefined : (data as { fields: FieldScreenings; findings: Findings | null }[])[0];
  return found?.findings ? { fields: found.fields, findings: found.findings } : null;
}

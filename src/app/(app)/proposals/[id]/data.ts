import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { Flag } from "@/lib/generation/commitments";
import type { Term } from "@/lib/generation/sections";
import { readStoredIntake, type StoredIntake } from "@/lib/intake/stored";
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
  const version = await supabase.from("proposal_versions").select("intake, sections, flags, commercial_terms, change_kind")
    .eq("proposal_id", id).eq("version_number", proposal.data.current_version).single();
  if (version.error) throw new Error("Could not load the proposal version");
  return {
    ...proposal.data, ...readText(version.data), intake: readStoredIntake(version.data.intake),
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
  const { data, error } = await supabase.from("proposal_versions").select("intake, sections, flags, commercial_terms").eq("id", versionId).single();
  if (error) throw new Error("Could not load the submitted version");
  return { ...readText(data), intake: readStoredIntake(data.intake) };
}

function readText({ sections, flags, commercial_terms }: { sections: unknown; flags: unknown; commercial_terms: unknown }) {
  const text = (sections ?? {}) as Record<string, string>;
  return { sections: text, flags: (flags ?? []) as Flag[], terms: (commercial_terms ?? []) as Term[], hasText: Object.keys(text).length > 0 };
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
  return data.map((item) => ({ ...item, actor: names.get(item.actor_id) ?? "Unknown user" }));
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
    .select("id, version_number, change_kind, created_at, intake, sections, commercial_terms, flags, author:profiles(full_name)")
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

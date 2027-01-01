import "server-only";
import { createHash } from "node:crypto";
import { readStoredIntake } from "@/lib/intake/stored";
import { createAdminClient } from "@/lib/supabase/admin";
import { toAppError } from "@/lib/errors";
import { renderProposal, type ProposalDocument } from "./pdf";
import { log } from "@/lib/log";

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

export function documentFrom(intake: unknown, sections: unknown): ProposalDocument {
  const details = readStoredIntake(intake);
  return {
    clientName: details.client_name, companyName: details.company_name, salespersonName: details.salesperson_name,
    dateOfCall: details.date_of_call, sections: (sections ?? {}) as Record<string, string>,
  };
}

export const filenameFor = (company: string, version: number) =>
  `Proposal - ${company.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "client"} - v${version}.pdf`;

export type CreateResult = { ok: true } | { ok: false; code: string; message: string };
const problems: Record<string, string> = {
  render_failed: "The PDF could not be produced. The approval is kept. Try again.",
  storage_failed: "The PDF could not be stored. The approval is kept. Try again.",
  busy: "The PDF is already being made. Reload in a moment.",
};
const problem = (code: string): CreateResult => ({ ok: false, code, message: problems[code]! });

/** Tests replace these to see what happens when producing or storing the file fails. */
export type Steps = { render?: typeof renderProposal; upload?: (path: string, bytes: Buffer) => Promise<boolean> };

async function uploadFile(path: string, bytes: Buffer) {
  const { error } = await createAdminClient().storage.from("documents").upload(path, bytes, { contentType: "application/pdf", upsert: false });
  return !error;
}

/**
 * Makes the one final PDF of an approved version. The database decides who may, and refuses any
 * version that is not approved and current. A stored file is never written over.
 */
export async function createFinalDocument(userId: string, versionId: string, { render = renderProposal, upload = uploadFile }: Steps = {}): Promise<CreateResult> {
  const admin = createAdminClient();
  const claim = await admin.rpc("claim_export", { p_actor_id: userId, p_version_id: versionId })
    .single<{ export_id: string; attempt: number; outcome: "claimed" | "ready" | "busy" }>();
  if (claim.error) {
    const { code, message } = toAppError(claim.error);
    return { ok: false, code, message };
  }
  const { export_id, attempt, outcome } = claim.data;
  if (outcome === "ready") return { ok: true };
  if (outcome === "busy") return problem("busy");

  const finish = async (values: { path: string; hash: string; size: number } | { error: string }) => {
    const { error } = await admin.rpc("finish_export", {
      p_actor_id: userId, p_export_id: export_id, p_attempt: attempt,
      p_path: "path" in values ? values.path : null, p_sha256: "hash" in values ? values.hash : null,
      p_size: "size" in values ? values.size : null, p_error_code: "error" in values ? values.error : null,
    });
    if (error) throw new Error("The document result could not be recorded");
  };

  let bytes: Buffer;
  let path: string;
  try {
    const version = await admin.from("proposal_versions").select("proposal_id, intake, sections").eq("id", versionId).single();
    if (version.error) throw new Error("version not read");
    bytes = await render(documentFrom(version.data.intake, version.data.sections), { draft: false });
    path = `${version.data.proposal_id}/${versionId}/${export_id}-${attempt}.pdf`;
  } catch (error) {
    log("error", "document.render_failed", { exportId: export_id, errorName: error instanceof Error ? error.name : "unknown" });
    await finish({ error: "render_failed" });
    return problem("render_failed");
  }
  if (!(await upload(path, bytes).catch(() => false))) {
    await finish({ error: "storage_failed" });
    return problem("storage_failed");
  }
  await finish({ path, hash: sha256(bytes), size: bytes.length });
  return { ok: true };
}

export type Stored = { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; reason: "missing" | "altered" };

/** The stored file, only if it is still exactly what was recorded when it was made. */
export async function readStoredDocument(path: string, expected: string): Promise<Stored> {
  const { data, error } = await createAdminClient().storage.from("documents").download(path);
  if (error) return { ok: false, reason: "missing" };
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (sha256(bytes) !== expected) {
    log("error", "document.altered", { code: "hash_mismatch" });
    return { ok: false, reason: "altered" };
  }
  return { ok: true, bytes };
}

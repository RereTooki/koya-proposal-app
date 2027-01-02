"use server";

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { contradictionFlags } from "@/lib/checks/details";
import { readFileSet } from "@/lib/checks/files";
import { submissionProblem } from "@/lib/checks/readiness";
import { clientLinkPath } from "@/lib/client-link";
import { createFinalDocument, sha256 } from "@/lib/documents/store";
import { messageOf, toAppError } from "@/lib/errors";
import type { Flag } from "@/lib/generation/commitments";
import { reasonProblem } from "@/lib/intake/reasons";
import { readStoredIntake } from "@/lib/intake/stored";
import { cleanText } from "@/lib/intake/validate";
import { claudeSettings } from "@/lib/generation/generate";
import { ConfigurationError } from "@/lib/env";
import { screenDetails } from "@/lib/screening/screen";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/server";
import { signedInUser, timeLimit } from "../action-helpers";
import { log, note, operation } from "@/lib/log";

export type ActionResult = { ok: true; path?: string } | { ok: false; message: string };

const refuse = (message: string) => ({ ok: false as const, message });
function explain(action: string, error: Parameters<typeof toAppError>[0]) {
  const { code, message } = toAppError(error);
  note({ code });
  if (code === "UNEXPECTED") {
    log("error", "database.failed", { action, code: error.code || "no_response" });
    return refuse("We could not confirm that this was done. Reload the page to see what was saved.");
  }
  return refuse(message);
}
const unreadable = refuse("The request could not be read, so nothing was changed.");

/** Runs one of the database functions as the signed-in person, who the database checks again. */
async function asPerson(name: string, args: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc(name, args).abortSignal(timeLimit());
  return error ? explain(name, error) : { ok: true };
}

const newer = "A newer version was saved after you opened this page. Nothing was submitted. Reload the page and review it.";
const submitSchema = z.strictObject({
  proposalId: z.uuid(), versionId: z.uuid(), contentHash: z.string().max(200), confirmed: z.array(z.string().max(50)).max(10),
  // The set of files on the person's screen, and whether they said that they compared them.
  filesHash: z.string().max(200), filesCompared: z.boolean(),
});
/**
 * Submits exactly the version and files that were on screen. Everything is checked again here, and
 * the database refuses it if either has changed by the time it is recorded.
 */
export async function submitForApproval(input: unknown): Promise<ActionResult> {
  return operation("approval.submit", {}, () => submitForApprovalNow(input));
}

async function submitForApprovalNow(input: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return unreadable;
  const { proposalId, versionId, contentHash, confirmed, filesHash, filesCompared } = parsed.data;
  note({ proposalId, versionId });
  const supabase = await createUserClient();
  const owned = await supabase.from("proposals").select("owner_id").eq("id", proposalId).maybeSingle();
  const version = await supabase.from("proposal_versions").select("version_number, intake, sections, flags").eq("id", versionId).eq("proposal_id", proposalId).maybeSingle();
  const found = await readFileSet(supabase, proposalId);
  if (owned.error || version.error || !found) return refuse("The service is unavailable, so nothing was submitted. Try again shortly.");
  if (owned.data?.owner_id !== user.id || !version.data) return refuse(messageOf("NOT_FOUND"));
  if (found.fingerprint !== filesHash) return refuse("The supporting files changed after you opened this page. Nothing was submitted. Reload the page and compare them again.");
  if (found.attached.some(({ status }) => status === "extracting")) return refuse("A supporting file is still being read. Nothing was submitted. Try again in a moment.");
  if (found.attached.length > 0 && !filesCompared) return refuse(messageOf("FILES_NOT_COMPARED"));
  const intake = readStoredIntake(version.data.intake);
  const problem = submissionProblem({
    intake, sections: (version.data.sections ?? {}) as Record<string, string>, flags: (version.data.flags ?? []) as Flag[],
  }, found.files);
  if (problem) return refuse(problem);
  // Details that were accepted when the text was generated are not checked, or paid for, again. Details written by hand, or
  // changed since, are checked now. The database takes no submission without the acceptance.
  let claude;
  try {
    claude = claudeSettings();
  } catch (failure) {
    if (!(failure instanceof ConfigurationError)) throw failure;
    return refuse("The details could not be checked, because the checking service is not set up. Nothing was submitted. Contact the administrator.");
  }
  const screened = await screenDetails(user, proposalId, version.data.version_number, intake, claude);
  if (!screened.ok) {
    note({ code: screened.code });
    if (screened.code === "VERSION_CONFLICT") return refuse(newer);
    return refuse(screened.advice || screened.instructions ? `Nothing was submitted. ${screened.message} Choose Edit to correct the call details.` : screened.message);
  }
  // Every contradiction must be settled in this very version. The database asks for the same.
  const flags = (version.data.flags ?? []) as Flag[];
  const open = contradictionFlags(intake, screened.contradictions).filter(({ id }) => !flags.some((flag) => flag.id === id && flag.status === "dismissed"));
  if (open.length > 0) return refuse(messageOf("CONTRADICTION_OPEN"));
  const { error } = await createAdminClient().rpc("submit_for_approval", {
    p_actor_id: user.id, p_proposal_id: proposalId, p_version_id: versionId, p_content_hash: contentHash, p_confirmed_term_ids: confirmed,
    p_files_hash: filesHash, p_files_compared: filesCompared,
  }).abortSignal(timeLimit());
  if (error?.message === "VERSION_CONFLICT") return refuse(newer);
  return error ? explain("submit_for_approval", error) : { ok: true };
}

const decideSchema = z.strictObject({
  requestId: z.uuid(), versionId: z.uuid(), contentHash: z.string().max(200), decision: z.enum(["approved", "rejected"]), comment: z.string().max(5000),
});
export async function decideApproval(input: unknown): Promise<ActionResult> {
  return operation("approval.decide", {}, () => decideApprovalNow(input));
}

async function decideApprovalNow(input: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return unreadable;
  const { requestId, versionId, contentHash, decision } = parsed.data;
  note({ versionId, decision });
  const comment = cleanText(parsed.data.comment);
  if (comment.includes("\0") || !comment.isWellFormed() || comment.length > 2000) return refuse("Keep the comment within 2,000 ordinary characters.");
  if (decision === "rejected" && !comment) return refuse(messageOf("COMMENT_REQUIRED"));
  const problem = decision === "rejected" ? reasonProblem(comment, "rejection") : null;
  if (problem) return refuse(`${problem} Nothing was decided.`);
  return asPerson("decide_approval", { p_request_id: requestId, p_version_id: versionId, p_content_hash: contentHash, p_decision: decision, p_comment: comment || null });
}

const withdrawSchema = z.strictObject({ requestId: z.uuid(), versionId: z.uuid(), contentHash: z.string().max(200), reason: z.string().max(5000) });
/** Takes back an approval before the client has been emailed. The database decides whether it still can be. */
export async function withdrawApproval(input: unknown): Promise<ActionResult> {
  return operation("approval.withdraw", {}, () => withdrawApprovalNow(input));
}

async function withdrawApprovalNow(input: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = withdrawSchema.safeParse(input);
  if (!parsed.success) return unreadable;
  const { requestId, versionId, contentHash } = parsed.data;
  note({ versionId });
  const reason = cleanText(parsed.data.reason);
  if (reason.includes("\0") || !reason.isWellFormed()) return refuse("The reason contains a character that cannot be saved. Retype it.");
  const problem = reasonProblem(reason, "withdrawal");
  if (problem) return refuse(`${problem} The approval was not withdrawn.`);
  return asPerson("withdraw_approval", { p_request_id: requestId, p_version_id: versionId, p_content_hash: contentHash, p_reason: reason });
}

export async function createDocument(versionId: unknown): Promise<ActionResult> {
  return operation("document.export", {}, () => createDocumentNow(versionId));
}

async function createDocumentNow(versionId: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const id = z.uuid().safeParse(versionId);
  if (!id.success) return unreadable;
  try {
    note({ versionId: id.data });
    const result = await createFinalDocument(user.id, id.data);
    if (!result.ok) note({ code: result.code });
    return result.ok ? { ok: true } : refuse(result.message);
  } catch {
    note({ code: "not_recorded" });
    return refuse("We could not confirm that the PDF was made. Reload the page to see.");
  }
}

/** The token is shown once, here. Only its hash is kept. */
export async function createClientLink(exportId: unknown): Promise<ActionResult> {
  return operation("client_link.create", {}, () => createClientLinkNow(exportId));
}

async function createClientLinkNow(exportId: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const id = z.uuid().safeParse(exportId);
  if (!id.success) return unreadable;
  note({ exportId: id.data });
  const token = randomBytes(32).toString("base64url");
  const { error } = await createAdminClient().rpc("create_client_link", { p_actor_id: user.id, p_export_id: id.data, p_token_hash: sha256(token) }).abortSignal(timeLimit());
  return error ? explain("create_client_link", error) : { ok: true, path: clientLinkPath(token) };
}

export async function revokeClientLink(linkId: unknown): Promise<ActionResult> {
  return operation("client_link.withdraw", {}, () => revokeClientLinkNow(linkId));
}

async function revokeClientLinkNow(linkId: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const id = z.uuid().safeParse(linkId);
  if (!id.success) return unreadable;
  note({ linkId: id.data });
  const { error } = await createAdminClient().rpc("revoke_client_link", { p_actor_id: user.id, p_link_id: id.data }).abortSignal(timeLimit());
  return error ? explain("revoke_client_link", error) : { ok: true };
}

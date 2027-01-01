"use server";

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { clientLinkPath } from "@/lib/client-link";
import { createFinalDocument, sha256 } from "@/lib/documents/store";
import { toAppError } from "@/lib/errors";
import { cleanText } from "@/lib/intake/validate";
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

const submitSchema = z.strictObject({ proposalId: z.uuid(), versionId: z.uuid(), confirmed: z.array(z.string().max(50)).max(10) });
export async function submitForApproval(input: unknown): Promise<ActionResult> {
  return operation("approval.submit", {}, () => submitForApprovalNow(input));
}

async function submitForApprovalNow(input: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return unreadable;
  const { proposalId, versionId, confirmed } = parsed.data;
  note({ proposalId, versionId });
  return asPerson("submit_for_approval", { p_proposal_id: proposalId, p_version_id: versionId, p_confirmed_term_ids: confirmed });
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
  if (decision === "rejected" && !comment) return refuse("Add a comment explaining the rejection.");
  return asPerson("decide_approval", { p_request_id: requestId, p_version_id: versionId, p_content_hash: contentHash, p_decision: decision, p_comment: comment || null });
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

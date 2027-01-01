"use server";

import { z } from "zod";
import { retryDelivery, sendProposal, type DeliveryResult } from "@/lib/email/delivery";
import { resendProvider } from "@/lib/email/resend";
import { emailSettings, replyAddress } from "@/lib/email/settings";
import { toAppError } from "@/lib/errors";
import { reasonProblem } from "@/lib/intake/reasons";
import { cleanText } from "@/lib/intake/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/server";
import { signedInUser, timeLimit } from "../action-helpers";
import type { ActionResult } from "./approval-actions";
import { note, operation } from "@/lib/log";

const refuse = (message: string) => ({ ok: false as const, message });
const unreadable = refuse("The request could not be read, so nothing was sent.");
const answer = (result: DeliveryResult): ActionResult => {
  note(result.ok ? { status: result.status } : { code: result.code, status: result.status });
  return result.ok ? { ok: true } : refuse(result.message);
};

async function prepared() {
  const settings = emailSettings();
  if ("missing" in settings) {
    note({ code: "email_not_configured", missing: settings.missing });
    return refuse("Email is not set up, so nothing was sent. The PDF and client link still work.");
  }
  return { ok: true as const, deps: { settings, provider: resendProvider({ apiKey: settings.apiKey, baseURL: settings.baseURL }) } };
}

const sendSchema = z.strictObject({ exportId: z.uuid(), recipient: z.email().max(254), attach: z.boolean() });
export async function sendToClient(input: unknown): Promise<ActionResult> {
  return operation("email.send", {}, () => sendToClientNow(input));
}

async function sendToClientNow(input: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return unreadable;
  const ready = await prepared();
  if (!ready.ok) return ready;
  try {
    const supabase = await createUserClient();
    const account = await supabase.auth.getUser();
    const replyTo = replyAddress(account.data.user?.email, ready.deps.settings.replyTo);
    if (!replyTo) return refuse("Replies would go to an address that cannot receive them, so nothing was sent. Ask your administrator to set EMAIL_REPLY_TO.");
    note({ exportId: parsed.data.exportId, attached: parsed.data.attach });
    return answer(await sendProposal({ userId: user.id, replyTo, ...parsed.data }, ready.deps));
  } catch {
    note({ code: "not_completed" });
    return refuse("We could not confirm the result. Reload the page to see what was saved before doing anything else.");
  }
}

export async function retrySend(deliveryId: unknown): Promise<ActionResult> {
  return operation("email.retry", {}, () => retrySendNow(deliveryId));
}

async function retrySendNow(deliveryId: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const id = z.uuid().safeParse(deliveryId);
  if (!id.success) return unreadable;
  const ready = await prepared();
  if (!ready.ok) return ready;
  try {
    note({ deliveryId: id.data });
    return answer(await retryDelivery(user.id, id.data, ready.deps));
  } catch {
    note({ code: "not_completed" });
    return refuse("We could not confirm the result. Reload the page to see what was saved.");
  }
}

const resolveSchema = z.strictObject({ deliveryId: z.uuid(), outcome: z.enum(["accepted", "delivered", "bounced", "failed"]), note: z.string().max(2000) });
export async function recordCheck(input: unknown): Promise<ActionResult> {
  return operation("email.record_check", {}, () => recordCheckNow(input));
}

async function recordCheckNow(input: unknown): Promise<ActionResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return unreadable;
  const seen = cleanText(parsed.data.note);
  if (seen.includes("\0") || !seen.isWellFormed() || seen.length < 10 || seen.length > 500) return refuse("Write what you saw, in 10 to 500 characters. Nothing was saved.");
  const problem = reasonProblem(seen, "note");
  if (problem) return refuse(`${problem} Nothing was saved.`);
  const { error } = await createAdminClient()
    .rpc("resolve_delivery", { p_actor_id: user.id, p_delivery_id: parsed.data.deliveryId, p_outcome: parsed.data.outcome, p_note: seen }).abortSignal(timeLimit());
  note({ deliveryId: parsed.data.deliveryId, status: parsed.data.outcome, ...(error && { code: toAppError(error).code }) });
  return error ? refuse(toAppError(error).message) : { ok: true };
}

import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { clientLinkPath } from "@/lib/client-link";
import { documentFrom, filenameFor, readStoredDocument, sha256 } from "@/lib/documents/store";
import { serverEnv } from "@/lib/env";
import { toAppError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { bodyTemplate, fillBody, subjectFor } from "./message";
import type { EmailMessage, EmailProvider, SendResult } from "./provider";
import type { EmailSettings } from "./settings";
import { log } from "@/lib/log";

/** Resend takes 40 MB per email, counted after the attachment is encoded as text. */
export const MAX_ENCODED_BYTES = 40 * 1024 * 1024;
export const encodedSize = (bytes: number) => Math.ceil(bytes / 3) * 4;

/** A delivery in one of these states leaves room for a new one. The database's unique index says the same. */
export const closedStatuses = ["failed", "bounced", "suppressed"];

export type DeliveryResult = { ok: true; status: string } | { ok: false; code: string; message: string; status?: string };
type Deps = { provider: EmailProvider; settings: EmailSettings; maxEncodedBytes?: number };

const refuse = (code: string, message: string, status?: string): DeliveryResult => ({ ok: false, code, message, status });
const fromDatabase = (action: string, error: Parameters<typeof toAppError>[0]) => {
  const { code, message } = toAppError(error);
  if (code === "UNEXPECTED") log("error", "database.failed", { action, code: error.code || "no_response" });
  return refuse(code, message);
};

/**
 * The token of the link in one delivery. It is worked out from the delivery, so a retry sends the
 * same link, and only its hash is ever stored.
 */
const linkToken = (deliveryId: string) => createHmac("sha256", serverEnv().SUPABASE_SECRET_KEY).update(`client-link:${deliveryId}`).digest("base64url");

/** Why the provider did not take an email, in words for the person sending. */
export const reasons: Record<string, string> = {
  daily_quota_exceeded: "The free daily email allowance is used up. Try again tomorrow.",
  monthly_quota_exceeded: "The free monthly email allowance is used up.",
  rate_limit_exceeded: "Too many requests at once. Wait a minute and try again.",
  validation_error: "Resend refused the email. Check the recipient address, the sender and that the domain is verified.",
  invalid_from_address: "Resend refused the sender address.",
  invalid_api_key: "Resend refused the application's key.",
  restricted_api_key: "The application's Resend key may not do this.",
  invalid_attachment: "Resend refused the attachment.",
  interrupted: "Sending was interrupted.",
  no_reply: "No clear answer came back from Resend.",
  // The library's name for a lost connection as well as for Resend's own fault.
  application_error: "No clear answer came back from Resend.",
};
export const reasonFor = (code: string | null) => (code ? reasons[code] ?? "Resend returned an error." : null);

function result(status: string, sent: SendResult): DeliveryResult {
  if (status === "accepted" || status === "delivered" || status === "delayed") return { ok: true, status };
  const code = sent.outcome === "accepted" ? "" : sent.code;
  if (status === "failed") return refuse(code, `The email was not sent. ${reasonFor(code)}`, status);
  return refuse(code || "unknown", `We could not confirm whether the email was sent. ${reasonFor(code) ?? ""} Do not send it another way until you have checked.`, status);
}

type Frozen = { id: string; sender: string; recipient: string; replyTo: string | null; subject: string; template: string; origin: string; attach: boolean; sha256: string };

function compose(frozen: Frozen, filename: string, bytes: Uint8Array): { message: EmailMessage; hash: string } {
  const { text, html } = fillBody(frozen.template, `${frozen.origin}${clientLinkPath(linkToken(frozen.id))}`);
  const message: EmailMessage = {
    from: frozen.sender, to: frozen.recipient, replyTo: frozen.replyTo, subject: frozen.subject, text, html, deliveryId: frozen.id,
    attachment: frozen.attach ? { filename, bytes } : null,
  };
  // Everything that reaches the provider, so a retry can be shown to be identical.
  const hash = sha256(JSON.stringify([message.from, message.to, message.replyTo, message.subject, text, html, frozen.attach ? [filename, frozen.sha256] : null]));
  return { message, hash };
}

async function loadExport(exportId: string) {
  const { data, error } = await createAdminClient().from("exports")
    .select("status, storage_path, sha256, size_bytes, version:proposal_versions(version_number, intake, sections)").eq("id", exportId).maybeSingle();
  if (error) throw new Error("Could not load the document");
  if (!data) return null;
  const version = data.version as unknown as { version_number: number; intake: Record<string, string>; sections: unknown };
  return { ...data, version, details: documentFrom(version.intake, version.sections), recipient: String(version.intake.client_email ?? "") };
}

/** What will be sent, for the person to check first. The link is made only when it is sent. */
export async function previewDelivery(exportId: string, sender: string, replyTo: string | null) {
  const found = await loadExport(exportId);
  if (!found || found.status !== "ready") return null;
  const attach = encodedSize(found.size_bytes!) <= MAX_ENCODED_BYTES;
  return {
    clientName: found.details.clientName, companyName: found.details.companyName, version: found.version.version_number,
    from: sender, to: found.recipient, replyTo, subject: subjectFor(found.details.companyName),
    body: bodyTemplate(found.details.clientName, found.details.salespersonName, attach).replace("{link}", "[secure link, created when you send]"),
    attachment: { filename: filenameFor(found.details.companyName, found.version.version_number), bytes: found.size_bytes!, sha256: found.sha256!, fits: attach },
  };
}
export type Preview = NonNullable<Awaited<ReturnType<typeof previewDelivery>>>;

async function stored(path: string, hash: string): Promise<Uint8Array | DeliveryResult> {
  const file = await readStoredDocument(path, hash);
  if (file.ok) return file.bytes;
  return refuse(file.reason, file.reason === "altered"
    ? "The stored PDF no longer matches what was approved, so nothing was sent. Tell your administrator."
    : "The stored PDF could not be read, so nothing was sent. Try again shortly.");
}

async function callAndRecord(deliveryId: string, attempt: number, message: EmailMessage, provider: EmailProvider): Promise<DeliveryResult> {
  // The same key for every attempt at this delivery, so the provider sends it once.
  log("info", "email.attempt", { deliveryId, attempt });
  const sent = await provider.send(message, `delivery/${deliveryId}`).catch((): SendResult => ({ outcome: "unknown", code: "no_reply" }));
  if (sent.outcome !== "accepted") log("warn", "email.not_accepted", { deliveryId, attempt, outcome: sent.outcome, code: sent.code });
  const args = {
    p_delivery_id: deliveryId, p_attempt: attempt, p_outcome: sent.outcome === "rejected" ? "failed" : sent.outcome,
    p_provider_id: sent.outcome === "accepted" ? sent.id : null, p_error_code: sent.outcome === "accepted" ? null : sent.code,
  };
  const admin = createAdminClient();
  let recorded = await admin.rpc("finish_delivery", args);
  if (recorded.error) recorded = await admin.rpc("finish_delivery", args);
  if (recorded.error) {
    log("error", "email.result_not_recorded", { deliveryId, attempt, code: "unrecorded" });
    return refuse("unrecorded", "The result could not be recorded. Do not send again: reload the page to see what was saved.", "unknown");
  }
  log("info", "email.delivery_state", { deliveryId, attempt, status: recorded.data as string });
  return result(recorded.data as string, sent);
}

export type SendRequest = { userId: string; replyTo: string | null; exportId: string; recipient: string; attach: boolean };

/** Sends the approved document of the current version, at most once. */
export async function sendProposal(request: SendRequest, { provider, settings, maxEncodedBytes = MAX_ENCODED_BYTES }: Deps): Promise<DeliveryResult> {
  const found = await loadExport(request.exportId);
  if (!found || found.status !== "ready") return refuse("NOT_APPROVED", "There is no approved PDF to send. Reload the page.");
  if (request.attach && encodedSize(found.size_bytes!) > maxEncodedBytes) {
    const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
    return refuse("pdf_too_large", `The PDF is ${mb(encodedSize(found.size_bytes!))} MB after encoding, over the limit of ${mb(maxEncodedBytes)} MB. Nothing was sent. Send the link without the attachment.`);
  }
  const bytes = await stored(found.storage_path!, found.sha256!);
  if (!(bytes instanceof Uint8Array)) return bytes;

  const id = randomUUID();
  const frozen: Frozen = {
    id, sender: settings.from, recipient: request.recipient, replyTo: request.replyTo, subject: subjectFor(found.details.companyName),
    template: bodyTemplate(found.details.clientName, found.details.salespersonName, request.attach), origin: settings.appOrigin, attach: request.attach, sha256: found.sha256!,
  };
  const { message, hash } = compose(frozen, filenameFor(found.details.companyName, found.version.version_number), bytes);
  const claim = await createAdminClient().rpc("claim_delivery", {
    p_actor_id: request.userId, p_delivery_id: id, p_export_id: request.exportId, p_recipient: frozen.recipient, p_sender: frozen.sender,
    p_reply_to: frozen.replyTo, p_subject: frozen.subject, p_body_template: frozen.template, p_link_origin: frozen.origin,
    p_token_hash: sha256(linkToken(id)), p_attach: frozen.attach, p_pdf_sha256: frozen.sha256, p_payload_hash: hash,
  }).single<{ delivery_id: string; outcome: "claimed" | "existing" }>();
  if (claim.error) return fromDatabase("claim_delivery", claim.error);
  if (claim.data.outcome === "existing") return refuse("already_sending", "This version already has a delivery. See its status below. Nothing more was sent.");
  return callAndRecord(id, 1, message, provider);
}

/** Tries an unknown send again, with the same key and the same content. */
export async function retryDelivery(userId: string, deliveryId: string, { provider }: Deps): Promise<DeliveryResult> {
  const admin = createAdminClient();
  const found = await admin.from("deliveries").select("*").eq("id", deliveryId).eq("created_by", userId).maybeSingle();
  if (found.error) return refuse("unavailable", "The service is unavailable, so nothing was sent.");
  if (!found.data) return refuse("NOT_FOUND", "This delivery does not exist, or you do not have access to it.");
  const row = found.data;
  const source = await loadExport(row.export_id);
  if (!source) return refuse("NOT_FOUND", "The document for this delivery could not be found.");
  const bytes = await stored(source.storage_path!, row.pdf_sha256);
  if (!(bytes instanceof Uint8Array)) return bytes;
  const { message, hash } = compose(
    { id: row.id, sender: row.sender, recipient: row.recipient, replyTo: row.reply_to, subject: row.subject, template: row.body_template, origin: row.link_origin, attach: row.attach_pdf, sha256: row.pdf_sha256 },
    filenameFor(source.details.companyName, source.version.version_number), bytes,
  );
  const claim = await admin.rpc("claim_delivery_retry", { p_actor_id: userId, p_delivery_id: deliveryId, p_payload_hash: hash });
  if (claim.error) return fromDatabase("claim_delivery_retry", claim.error);
  return callAndRecord(deliveryId, claim.data as number, message, provider);
}

import { createHmac, randomUUID } from "node:crypto";

export const webhookSecret = "whsec_" + Buffer.from("made-up-webhook-secret-for-tests").toString("base64");

/** A provider event signed the way Resend signs it. */
export function signedEvent(type: string, data: { email_id: string; tags?: Record<string, string> }, options: { id?: string; secret?: string; at?: Date } = {}) {
  const id = options.id ?? `msg_${randomUUID()}`;
  const at = options.at ?? new Date();
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const body = JSON.stringify({ type, created_at: at.toISOString(), data });
  const key = Buffer.from((options.secret ?? webhookSecret).replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { body, headers: { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}`, "content-type": "application/json" } };
}

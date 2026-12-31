import "server-only";
import { Resend } from "resend";
import { z } from "zod";
import type { EmailProvider, SendResult } from "./provider";

/**
 * Only a pretend server on this computer may replace the real one. The library would otherwise
 * take any address from RESEND_BASE_URL and send the key and the client's details there.
 */
export function resendAddress(override: string | undefined): string {
  return override && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(override) ? override.replace(/\/$/, "") : "https://api.resend.com";
}

const TIMEOUT_MS = 20_000;
/** Answers that mean the email was certainly not taken. Anything else unclear stays unknown. */
const refused = new Set([
  "validation_error", "missing_required_field", "missing_required_parameter", "invalid_attachment", "invalid_parameter", "invalid_from_address",
  "invalid_idempotency_key", "missing_api_key", "invalid_api_key", "restricted_api_key", "suspended_api_key", "invalid_access", "invalid_permission",
  "not_found", "method_not_allowed", "email_above_quota", "daily_quota_exceeded", "monthly_quota_exceeded", "rate_limit_exceeded",
]);

const eventSchema = z.object({
  type: z.string().max(100),
  created_at: z.iso.datetime({ offset: true }),
  data: z.object({ email_id: z.string().min(1).max(200), tags: z.record(z.string(), z.string()).optional() }),
});

type Settings = { apiKey: string; webhookSecret?: string; baseURL?: string };

export function resendProvider({ apiKey, webhookSecret, baseURL }: Settings): EmailProvider {
  // Its own debug log would print what was being sent.
  delete process.env.RESEND_DEBUG;
  const client = new Resend(apiKey, { baseUrl: resendAddress(baseURL) });
  return {
    async send(message, idempotencyKey): Promise<SendResult> {
      try {
        const { data, error } = await client.emails.send({
          from: message.from, to: [message.to], subject: message.subject, text: message.text, html: message.html,
          ...(message.replyTo && { replyTo: message.replyTo }),
          ...(message.attachment && { attachments: [{ filename: message.attachment.filename, content: Buffer.from(message.attachment.bytes), contentType: "application/pdf" }] }),
          tags: [{ name: "delivery_id", value: message.deliveryId }],
        }, { idempotencyKey, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (data?.id) return { outcome: "accepted", id: data.id };
        const code = /^[a-z_]{1,60}$/.test(error?.name ?? "") ? error!.name : "no_reply";
        return { outcome: refused.has(code) ? "rejected" : "unknown", code };
      } catch {
        return { outcome: "unknown", code: "no_reply" };
      }
    },

    readEvent(rawBody, headers) {
      const [id, timestamp, signature] = ["svix-id", "svix-timestamp", "svix-signature"].map((name) => headers.get(name));
      if (!webhookSecret || !id || !timestamp || !signature) return null;
      try {
        // Also refuses a signature whose time is more than a few minutes old.
        const payload: unknown = client.webhooks.verify({ payload: rawBody, headers: { id, timestamp, signature }, webhookSecret });
        const event = eventSchema.safeParse(payload);
        if (!event.success) return null;
        const tagged = z.uuid().safeParse(event.data.data.tags?.delivery_id);
        return { id: id.slice(0, 200), type: event.data.type, providerId: event.data.data.email_id, deliveryId: tagged.success ? tagged.data : null, occurredAt: event.data.created_at };
      } catch {
        return null;
      }
    },
  };
}

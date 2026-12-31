import { resendProvider } from "@/lib/email/resend";
import { createAdminClient } from "@/lib/supabase/admin";

const reply = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
const MAX_BYTES = 100_000;

/** Resend calls this. Only a correctly signed, recent request changes anything. */
export async function POST(request: Request) {
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) return reply(503, "Not configured");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return reply(413, "Too large");
  // The signature covers the exact characters received.
  const body = await request.text();
  if (body.length > MAX_BYTES) return reply(413, "Too large");
  // Checking a signature needs no sending key, only the library's own format of one.
  const event = resendProvider({ apiKey: "re_verification_only", webhookSecret }).readEvent(body, request.headers);
  if (!event) return reply(401, "Refused");
  const { data, error } = await createAdminClient().rpc("record_delivery_event", {
    p_event_id: event.id, p_type: event.type, p_provider_id: event.providerId, p_delivery_id: event.deliveryId, p_occurred_at: event.occurredAt,
  });
  if (error) {
    console.error("delivery event not recorded", error.code || "no response");
    // Resend will try again.
    return reply(500, "Not recorded");
  }
  return reply(200, String(data));
}

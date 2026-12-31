/** The only thing delivery code knows about an email service, so another could take its place. */
export type EmailMessage = {
  from: string; to: string; replyTo: string | null; subject: string; text: string; html: string;
  attachment: { filename: string; bytes: Uint8Array } | null;
  /** Comes back with every provider event, so an event can be matched even if the reply was lost. */
  deliveryId: string;
};

/**
 * accepted: the provider took the email. rejected: it certainly did not. unknown: it may have.
 * The code is a short name from a known list, never the provider's own message.
 */
export type SendResult = { outcome: "accepted"; id: string } | { outcome: "rejected" | "unknown"; code: string };

export type EmailEvent = { id: string; type: string; providerId: string; deliveryId: string | null; occurredAt: string };

export interface EmailProvider {
  send(message: EmailMessage, idempotencyKey: string): Promise<SendResult>;
  /** Null unless the request really came from the provider. */
  readEvent(rawBody: string, headers: Headers): EmailEvent | null;
}

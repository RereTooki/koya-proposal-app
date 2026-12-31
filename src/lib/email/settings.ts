import "server-only";

/** Email is only ever sent from this subdomain, never from the website's own domain. */
export const SENDING_DOMAIN = "mail.reretooki.com";

export type EmailSettings = { apiKey: string; from: string; appOrigin: string; baseURL?: string; replyTo?: string };

const address = (from: string) => (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim().toLowerCase();

/** Domains set aside for examples and tests. Nothing sent to them is ever received. */
const reserved = /(^|[@.])(example\.(com|org|net)|example|test|invalid|localhost)$/i;

/**
 * Where a client's reply goes: the salesperson's own address, or EMAIL_REPLY_TO when that one is a
 * made-up test address. Null when neither could receive it, and then nothing is sent.
 */
export function replyAddress(account: string | null | undefined, fallback?: string): string | null {
  return account && !reserved.test(account) ? account : fallback ?? null;
}

/** The settings, or what is missing. Values are never repeated back. */
export function emailSettings(source: Record<string, string | undefined> = process.env): EmailSettings | { missing: string[] } {
  const apiKey = source.RESEND_API_KEY?.trim() ?? "";
  const from = source.EMAIL_FROM?.trim() ?? "";
  const missing: string[] = [];
  if (!/^re_\S+$/.test(apiKey)) missing.push("RESEND_API_KEY");
  if (!/^[^@\s<>]+@[^@\s<>]+$/.test(address(from)) || !address(from).endsWith(`@${SENDING_DOMAIN}`) || /[\r\n]/.test(from)) missing.push("EMAIL_FROM");
  // Set by the owner once Resend shows the domain as verified. A sending-only key cannot ask.
  if (source.EMAIL_DOMAIN_VERIFIED?.trim() !== "true") missing.push("EMAIL_DOMAIN_VERIFIED");
  let appOrigin = "";
  try {
    const url = new URL(source.APP_URL?.trim() ?? "");
    if (url.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(url.hostname)) appOrigin = url.origin;
  } catch {
    // Reported below.
  }
  if (!appOrigin) missing.push("APP_URL");
  const replyTo = source.EMAIL_REPLY_TO?.trim() || undefined;
  if (replyTo && !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(replyTo)) missing.push("EMAIL_REPLY_TO");
  return missing.length > 0 ? { missing } : { apiKey, from, appOrigin, baseURL: source.RESEND_BASE_URL, replyTo };
}

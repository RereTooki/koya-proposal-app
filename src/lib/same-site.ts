/**
 * True only for a request sent by this application's own pages. Browsers add these headers
 * themselves, and another website cannot change them.
 */
export function isSameSite(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  try {
    return Boolean(host) && new URL(headers.get("origin") ?? "").host === host;
  } catch {
    return false;
  }
}

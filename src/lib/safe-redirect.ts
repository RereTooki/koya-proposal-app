/** Only allows paths inside this app, so a crafted link cannot send a user elsewhere after sign-in. */
export function safeRedirectPath(value: unknown): string {
  const fallback = "/dashboard";
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const base = "http://app.invalid";
    const url = new URL(value, base);
    return url.origin === base && !url.pathname.startsWith("//") ? url.pathname + url.search : fallback;
  } catch {
    return fallback;
  }
}

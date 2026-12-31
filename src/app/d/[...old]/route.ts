/**
 * Links once carried their token in the path, where request logs record it. They are refused without
 * looking at the token, and not redirected.
 */
export function GET() {
  return new Response("This link no longer works. Ask your contact at Koya Talent for a new one.", {
    status: 410,
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "content-type": "text/plain; charset=utf-8" },
  });
}

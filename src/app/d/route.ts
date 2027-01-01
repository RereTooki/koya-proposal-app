import { isLinkToken } from "@/lib/client-link";
import { filenameFor, readStoredDocument, sha256 } from "@/lib/documents/store";
import { isSameSite } from "@/lib/same-site";
import { createAdminClient } from "@/lib/supabase/admin";
import { note, operation } from "@/lib/log";

// Referrer-Policy and Content-Security-Policy for these addresses are set in next.config.ts.
const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" };
const plain = (status: number, message: string) => new Response(message, { status, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
const invalid = () => plain(404, "This link is not valid.");

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proposal | Koya Talent</title>
<style>
body { margin: 0; height: 100vh; height: 100dvh; display: flex; flex-direction: column; font-family: system-ui, sans-serif; color: #1c1917; background: #fafaf9; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 12px 16px; }
p { margin: 0; overflow-wrap: anywhere; }
a { color: #115e59; }
iframe { flex: 1; width: 100%; border: 0; }
</style>
</head>
<body>
<header><p id="message" role="status">Opening your proposal…</p><a id="download" hidden>Download PDF</a></header>
<noscript><p style="padding: 0 16px">This page needs JavaScript to open your proposal. Your email may also have it attached as a PDF.</p></noscript>
<script src="/d/view.js"></script>
</body>
</html>`;

/** The page a client link opens. It is the same for everyone: the token stays in the browser. */
export function GET() {
  return new Response(page, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
}

/**
 * The document, for the token in the request body. No sign-in: the long random token is the
 * permission. The file is served here rather than through a storage link, so that withdrawing the
 * link takes effect at once. The token is never logged.
 */
export async function POST(request: Request) {
  return operation("client_link.open", {}, () => serve(request));
}

async function serve(request: Request) {
  if (!isSameSite(request.headers)) return plain(403, "This request was refused.");
  if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length") ?? 0) > 1000) return invalid();
  const body: unknown = await request.json().catch(() => null);
  const token = (body as { token?: unknown } | null)?.token;
  if (!isLinkToken(token)) {
    note({ code: "invalid_link" });
    return invalid();
  }
  const { data, error } = await createAdminClient().from("client_links")
    .select("expires_at, revoked_at, export:exports(status, storage_path, sha256, request:approval_requests(status), version:proposal_versions(version_number, intake))")
    .eq("token_hash", sha256(token)).maybeSingle();
  if (error) return plain(503, "The document is unavailable just now. Try again shortly.");
  if (!data) {
    note({ code: "unknown_link" });
    return invalid();
  }
  if (data.revoked_at || Date.parse(data.expires_at) <= Date.now()) {
    note({ code: data.revoked_at ? "withdrawn" : "expired" });
    return plain(410, "This link has expired or been withdrawn. Ask your contact at Koya Talent for a new one.");
  }
  // Withdrawing an approval also withdraws its links. This is a second guard.
  if ((data.export as unknown as { request: { status: string } | null }).request?.status !== "approved") {
    note({ code: "approval_withdrawn" });
    return plain(410, "This link has expired or been withdrawn. Ask your contact at Koya Talent for a new one.");
  }
  note({ version: (data.export as unknown as { version: { version_number: number } }).version.version_number });
  const document = data.export as unknown as { status: string; storage_path: string; sha256: string; version: { version_number: number; intake: { company_name?: string } } };
  if (document.status !== "ready") return invalid();
  const stored = await readStoredDocument(document.storage_path, document.sha256);
  if (!stored.ok) return plain(503, "The document is unavailable. Ask your contact at Koya Talent.");
  const name = filenameFor(String(document.version.intake.company_name ?? ""), document.version.version_number);
  return new Response(stored.bytes, {
    headers: { ...headers, "content-type": "application/pdf", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}` },
  });
}

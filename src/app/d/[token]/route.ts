import { filenameFor, readStoredDocument, sha256 } from "@/lib/documents/store";
import { createAdminClient } from "@/lib/supabase/admin";

const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" };
const plain = (status: number, message: string) => new Response(message, { status, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });

/**
 * The client's link. No sign-in: the long random token is the permission. The file is served here
 * rather than through a storage link, so that withdrawing the link takes effect at once.
 */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return plain(404, "This link is not valid.");
  const { data, error } = await createAdminClient().from("client_links")
    .select("expires_at, revoked_at, export:exports(status, storage_path, sha256, version:proposal_versions(version_number, intake))")
    .eq("token_hash", sha256(token)).maybeSingle();
  if (error) return plain(503, "The document is unavailable just now. Try again shortly.");
  if (!data) return plain(404, "This link is not valid.");
  if (data.revoked_at || Date.parse(data.expires_at) <= Date.now()) return plain(410, "This link has expired or been withdrawn. Ask your contact at Koya Talent for a new one.");
  const document = data.export as unknown as { status: string; storage_path: string; sha256: string; version: { version_number: number; intake: { company_name?: string } } };
  if (document.status !== "ready") return plain(404, "This link is not valid.");
  const stored = await readStoredDocument(document.storage_path, document.sha256);
  if (!stored.ok) return plain(503, "The document is unavailable. Ask your contact at Koya Talent.");
  const name = filenameFor(String(document.version.intake.company_name ?? ""), document.version.version_number);
  return new Response(stored.bytes, {
    headers: { ...headers, "content-type": "application/pdf", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}` },
  });
}

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { filenameFor, readStoredDocument } from "@/lib/documents/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/server";

const plain = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const LINK_SECONDS = 60;

/** Checks who is asking and that the file is unaltered, then hands out a link that lasts one minute. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; exportId: string }> }) {
  if (!(await getCurrentUser())) return plain(401, "Sign in to download this document.");
  const { id, exportId } = await params;
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(exportId).success) return plain(404, "Not found.");
  // Row-level security decides who sees the record.
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("exports").select("status, storage_path, sha256, request:approval_requests(status), version:proposal_versions(version_number, intake)")
    .eq("id", exportId).eq("proposal_id", id).maybeSingle();
  if (error) return plain(503, "The service is unavailable. Try again shortly.");
  if (!data || data.status !== "ready") return plain(404, "Not found.");
  // The file is kept as a record, but it is not handed out once its approval was withdrawn.
  if ((data.request as unknown as { status: string } | null)?.status !== "approved") return plain(409, "The approval of this version was withdrawn, so its document can no longer be downloaded.");
  const stored = await readStoredDocument(data.storage_path, data.sha256);
  if (!stored.ok) {
    return plain(409, stored.reason === "altered"
      ? "The stored file no longer matches what was approved, so it has been blocked. Tell your administrator."
      : "The stored file could not be read. Try again shortly.");
  }
  const version = data.version as unknown as { version_number: number; intake: { company_name?: string } };
  const link = await createAdminClient().storage.from("documents")
    .createSignedUrl(data.storage_path, LINK_SECONDS, { download: filenameFor(String(version.intake.company_name ?? ""), version.version_number) });
  if (link.error) return plain(503, "A download link could not be made. Try again shortly.");
  return new Response(null, { status: 303, headers: { location: link.data.signedUrl, "cache-control": "no-store" } });
}

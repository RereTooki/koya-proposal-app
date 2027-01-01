import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256 } from "@/lib/documents/store";
import { hasUsableText } from "@/lib/intake/quality";
import type { CheckFile } from "./conflicts";

export type FileSet = {
  /** Files with text that can be compared. */
  files: CheckFile[];
  /** Every file still attached, including one that could not be read. A person must compare that one. */
  attached: { id: string; filename: string; status: string }[];
  /** Names this exact set of files. The database works out the same value, so a change is noticed. */
  fingerprint: string;
};

/** Must match private.files_fingerprint in migration 0010. */
export const fingerprintOf = (rows: { id: string; status: string; content_hash: string | null }[]) =>
  sha256([...rows].sort((a, b) => (a.id < b.id ? -1 : 1)).map((row) => `${row.id}:${row.status}:${row.content_hash ?? ""}`).join(","));

/** Row-level security returns only the owner's files. Null means that they could not be read. */
export async function readFileSet(reader: SupabaseClient, proposalId: string): Promise<FileSet | null> {
  const { data, error } = await reader.from("materials").select("id, filename, status, content_hash, extracted_text")
    .eq("proposal_id", proposalId).is("removed_at", null).order("created_at").order("id");
  if (error) return null;
  return {
    files: data.filter((row) => row.status === "ready" && hasUsableText(row.extracted_text))
      .map((row) => ({ id: row.id, filename: row.filename, text: row.extracted_text, hash: row.content_hash ?? sha256(row.extracted_text) })),
    attached: data.map(({ id, filename, status }) => ({ id, filename, status })),
    fingerprint: fingerprintOf(data),
  };
}

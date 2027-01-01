import "server-only";
import { createHash } from "node:crypto";
import { toAppError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractMaterial } from "./extract";
import { failureReasons, type FailureReason, type FileType } from "./limits";
import { log, note } from "@/lib/log";

export type ProcessResult = { ok: true } | { ok: false; message: string };
const timeLimit = () => AbortSignal.timeout(15_000);

function explain(action: string, error: Parameters<typeof toAppError>[0]): ProcessResult {
  const { code, message } = toAppError(error);
  note({ code });
  if (code === "UNEXPECTED") log("error", "database.failed", { action, code: error.code || "no_response" });
  return { ok: false, message };
}

/**
 * Reads an uploaded file and records what happened. The database checks that it belongs to this
 * person. Nothing is marked as read unless there is text to show for it.
 */
export async function processMaterial(userId: string, materialId: string): Promise<ProcessResult> {
  const admin = createAdminClient();
  const claim = await admin.rpc("begin_extraction", { p_actor_id: userId, p_material_id: materialId }).abortSignal(timeLimit());
  if (claim.error) return explain("begin_extraction", claim.error);
  if (claim.data !== "yes") return { ok: true };
  const row = await admin.from("materials").select("storage_path, file_type, size_bytes").eq("id", materialId).single();
  if (row.error) return { ok: false, message: "The file could not be read just now. Try again shortly." };

  const finish = async (reason: FailureReason | null, text: string | null, hash: string | null): Promise<ProcessResult> => {
    const { data, error } = await admin.rpc("finish_extraction", { p_actor_id: userId, p_material_id: materialId, p_error_code: reason, p_text: text, p_hash: hash })
      .abortSignal(timeLimit());
    if (error) return explain("finish_extraction", error);
    note({ status: String(data), fileType: row.data.file_type, sizeBytes: row.data.size_bytes, ...(reason && { code: reason }) });
    return data === "ready" ? { ok: true } : { ok: false, message: reason ? failureReasons[reason] : "The file was not read. See the reason beside it." };
  };

  const file = await admin.storage.from("materials").download(row.data.storage_path);
  if (file.error) return finish("not_uploaded", null, null);
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex");
  // Only the file that was announced is accepted.
  if (bytes.length !== row.data.size_bytes) return finish("wrong_content", null, hash);
  const result = await extractMaterial(bytes, row.data.file_type as FileType).catch(() => ({ ok: false as const, reason: "extraction_error" as const }));
  return result.ok ? finish(null, result.text, hash) : finish(result.reason, null, hash);
}

"use server";

import { z } from "zod";
import { toAppError } from "@/lib/errors";
import { failureReasons, MAX_FILE_BYTES, safeFilename, typeFromName } from "@/lib/materials/limits";
import { processMaterial } from "@/lib/materials/process";
import { createAdminClient } from "@/lib/supabase/admin";
import { signedInUser, timeLimit } from "../action-helpers";
import { log, note, operation } from "@/lib/log";

export type MaterialResult = { ok: true } | { ok: false; message: string };
export type Reservation = { ok: true; materialId: string; path: string } | { ok: false; message: string };

const refuse = (message: string) => ({ ok: false as const, message });

function explain(action: string, error: Parameters<typeof toAppError>[0]) {
  const { code, message } = toAppError(error);
  note({ code });
  if (code === "UNEXPECTED") log("error", "database.failed", { action, code: error.code || "no_response" });
  return refuse(message);
}

const reserveSchema = z.strictObject({ proposalId: z.uuid(), name: z.string().min(1).max(1000), size: z.number().int().min(0).max(1e12) });

/** Step 1. Records the file and allows one upload to one path for ten minutes. */
export async function reserveUpload(input: unknown): Promise<Reservation> {
  return operation("material.reserve", {}, () => reserveUploadNow(input));
}

async function reserveUploadNow(input: unknown): Promise<Reservation> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const parsed = reserveSchema.safeParse(input);
  if (!parsed.success) return refuse("The request could not be read.");
  const { proposalId, size } = parsed.data;
  const name = safeFilename(parsed.data.name);
  const type = typeFromName(name);
  if (!name || !type) return refuse("Only PDF, Word (.docx), text (.txt) and Markdown (.md) files can be added.");
  if (size === 0) return refuse(failureReasons.empty);
  if (size > MAX_FILE_BYTES) return refuse(failureReasons.too_large);
  const { data, error } = await createAdminClient()
    .rpc("reserve_material", { p_actor_id: user.id, p_proposal_id: proposalId, p_filename: name, p_file_type: type, p_size: size })
    .abortSignal(timeLimit()).single<{ material_id: string; storage_path: string }>();
  if (error) return explain("reserve_material", error);
  note({ proposalId, materialId: data.material_id, fileType: type, sizeBytes: size });
  return { ok: true, materialId: data.material_id, path: data.storage_path };
}

/** Step 3, after the browser has uploaded the file. Reads it and records what happened. */
export async function processUpload(materialId: unknown): Promise<MaterialResult> {
  return operation("material.extraction", {}, () => processUploadNow(materialId));
}

async function processUploadNow(materialId: unknown): Promise<MaterialResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const id = z.uuid().safeParse(materialId);
  if (id.success) note({ materialId: id.data });
  return id.success ? processMaterial(user.id, id.data) : refuse("The request could not be read.");
}

/** Takes the file out of use and deletes the stored copy. Quotations already saved in versions stay. */
export async function removeMaterial(materialId: unknown): Promise<MaterialResult> {
  return operation("material.remove", {}, () => removeMaterialNow(materialId));
}

async function removeMaterialNow(materialId: unknown): Promise<MaterialResult> {
  const user = await signedInUser("");
  if ("ok" in user) return refuse(user.message);
  const id = z.uuid().safeParse(materialId);
  if (!id.success) return refuse("The request could not be read.");
  note({ materialId: id.data });
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("remove_material", { p_actor_id: user.id, p_material_id: id.data }).abortSignal(timeLimit());
  if (error) return explain("remove_material", error);
  const removed = await admin.storage.from("materials").remove([data as string]);
  if (removed.error) log("error", "material.stored_copy_not_deleted", { materialId: id.data });
  return { ok: true };
}

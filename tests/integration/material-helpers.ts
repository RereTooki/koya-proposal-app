import { processMaterial } from "@/lib/materials/process";
import { contentTypes, type FileType } from "@/lib/materials/limits";
import { admin, type TestUser } from "./helpers";

export const reserve = (user: TestUser, proposalId: string, filename: string, type: FileType, size: number) =>
  admin.rpc("reserve_material", { p_actor_id: user.id, p_proposal_id: proposalId, p_filename: filename, p_file_type: type, p_size: size })
    .single<{ material_id: string; storage_path: string }>();

export const put = (user: TestUser, path: string, bytes: Uint8Array, type: FileType = "txt", upsert = false) =>
  user.client.storage.from("materials").upload(path, bytes, { contentType: contentTypes[type], upsert });

export const row = async (id: string) => (await admin.from("materials").select("*").eq("id", id).single()).data!;

/** Reserve, upload as the person, then read: what the page does. */
export async function addFile(user: TestUser, proposalId: string, filename: string, type: FileType, bytes: Uint8Array) {
  const reserved = await reserve(user, proposalId, filename, type, bytes.length);
  if (reserved.error) throw reserved.error;
  const sent = await put(user, reserved.data.storage_path, bytes, type);
  if (sent.error) throw sent.error;
  const result = await processMaterial(user.id, reserved.data.material_id);
  return { id: reserved.data.material_id, path: reserved.data.storage_path, result };
}

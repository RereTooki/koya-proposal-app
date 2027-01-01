import { beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/d/route";
import { createFinalDocument, readStoredDocument, sha256 } from "@/lib/documents/store";
import { admin, intake, linkRequest, newVisitor, saveVersion, signedInUser, submittedProposal, withDatabase, type TestUser } from "./helpers";

let owner: TestUser, other: TestUser, approver: TestUser;
beforeAll(async () => {
  [owner, other, approver] = await Promise.all([signedInUser("docowner", "salesperson"), signedInUser("docother", "salesperson"), signedInUser("docapprover", "approver")]);
});
const logged: string[] = [];
for (const level of ["error", "warn", "info", "log"] as const) vi.spyOn(console, level).mockImplementation((...items) => { logged.push(items.map(String).join(" ")); });

async function approvedProposal() {
  const made = await submittedProposal(owner);
  const decided = await approver.client.rpc("decide_approval", { ...made.decision, p_decision: "approved", p_comment: null });
  if (decided.error) throw decided.error;
  return made;
}
const exportsOf = async (id: string) => (await admin.from("exports").select("*").eq("proposal_id", id).order("created_at")).data!;
const made = async (id: string) => (await exportsOf(id))[0]!;
const link = async (exportId: string, as = owner) => {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const result = await admin.rpc("create_client_link", { p_actor_id: as.id, p_export_id: exportId, p_token_hash: sha256(token) });
  return { token, error: result.error };
};
const open = (token: unknown, headers?: Record<string, string>) => POST(linkRequest(token, headers));

describe("approved documents", () => {
  it("makes a PDF only for an approved version", async () => {
    const pending = await submittedProposal(owner);
    expect(await createFinalDocument(owner.id, pending.versionId)).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect((await approver.client.rpc("decide_approval", { ...pending.decision, p_decision: "rejected", p_comment: "Fix the scope." })).error).toBeNull();
    expect(await createFinalDocument(owner.id, pending.versionId)).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect(await exportsOf(pending.proposalId)).toEqual([]);
  });

  it("stores one private PDF linked to the proposal, version and approval, however often it is asked for", async () => {
    const { proposalId, versionId, requestId } = await approvedProposal();
    const both = await Promise.all([createFinalDocument(owner.id, versionId), createFinalDocument(approver.id, versionId)]);
    expect(both.filter((result) => result.ok).length).toBeGreaterThanOrEqual(1);
    expect(await createFinalDocument(owner.id, versionId)).toEqual({ ok: true });
    const all = await exportsOf(proposalId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ status: "ready", version_id: versionId, request_id: requestId, attempts: 1 });
    const stored = await readStoredDocument(all[0]!.storage_path, all[0]!.sha256);
    expect(stored.ok && stored.bytes.length).toBe(all[0]!.size_bytes);
    const audit = await admin.from("audit_events").select("details").eq("proposal_id", proposalId).eq("action", "document.created");
    expect(audit.data).toHaveLength(1);
    // Permanent: not even the server key can change or delete the record.
    expect((await admin.from("exports").update({ sha256: "0".repeat(64) }).eq("id", all[0]!.id)).error).not.toBeNull();
    await expect(withDatabase((db) => db.query("update public.exports set sha256 = 'x' where id = $1", [all[0]!.id]))).rejects.toThrow();
  });

  it("T52 (simulated): a failed render or upload keeps the approval, and a retry works", async () => {
    const { proposalId, versionId } = await approvedProposal();
    expect(await createFinalDocument(owner.id, versionId, { render: async () => { throw new Error("boom"); } })).toMatchObject({ ok: false, code: "render_failed" });
    expect(await made(proposalId)).toMatchObject({ status: "failed", error_code: "render_failed", storage_path: null });
    expect(await createFinalDocument(owner.id, versionId, { upload: async () => false })).toMatchObject({ ok: false, code: "storage_failed" });
    expect((await admin.from("proposals").select("status").eq("id", proposalId).single()).data!.status).toBe("approved");
    expect(await createFinalDocument(owner.id, versionId)).toEqual({ ok: true });
    expect(await made(proposalId)).toMatchObject({ status: "ready", attempts: 3, error_code: null });
  });

  it("T53: a stored PDF that was altered is refused", async () => {
    const { proposalId, versionId } = await approvedProposal();
    await createFinalDocument(owner.id, versionId);
    const file = await made(proposalId);
    const { token } = await link(file.id);
    expect((await open(token)).status).toBe(200);
    const altered = await admin.storage.from("documents").upload(file.storage_path, new TextEncoder().encode("%PDF-1.7 tampered"), { contentType: "application/pdf", upsert: true });
    expect(altered.error).toBeNull();
    expect(await readStoredDocument(file.storage_path, file.sha256)).toEqual({ ok: false, reason: "altered" });
    expect((await open(token)).status).toBe(503);
  });

  it("T47: only the owner and a reviewing approver can reach a document, and no browser session can read storage", async () => {
    const { proposalId, versionId } = await approvedProposal();
    expect(await createFinalDocument(other.id, versionId)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    await createFinalDocument(owner.id, versionId);
    const file = await made(proposalId);
    for (const [client, count] of [[owner.client, 1], [approver.client, 1], [other.client, 0], [newVisitor(), 0]] as const) {
      expect((await client.from("exports").select("id").eq("id", file.id)).data ?? []).toHaveLength(count);
    }
    for (const user of [owner, approver, other]) {
      expect((await user.client.storage.from("documents").download(file.storage_path)).error).not.toBeNull();
      expect((await user.client.storage.from("documents").upload(`${proposalId}/x.pdf`, new Uint8Array([1]))).error).not.toBeNull();
      expect((await user.client.rpc("claim_export", { p_actor_id: owner.id, p_version_id: versionId })).error).not.toBeNull();
    }
    expect((await link(file.id, other)).error?.message).toBe("NOT_FOUND");
    expect((await link(file.id, approver)).error?.message).toBe("NOT_FOUND");
  });

  it("T49 and T54: changing the client's email needs a fresh approval before a new document or link", async () => {
    const { proposalId, versionId } = await approvedProposal();
    await createFinalDocument(owner.id, versionId);
    const file = await made(proposalId);
    const first = await link(file.id);
    expect(first.error).toBeNull();
    const changed = await saveVersion(owner.id, proposalId, 2, { p_change_kind: "intake", p_intake: { ...intake, client_email: "new@example.com" } });
    expect((await admin.from("proposals").select("status").eq("id", proposalId).single()).data!.status).toBe("ready_for_review");
    expect(await createFinalDocument(owner.id, changed.data![0].version_id)).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect((await link(file.id)).error?.message).toBe("NOT_APPROVED");
    // The link already given keeps showing the approved version it was made for.
    expect((await open(first.token)).status).toBe(200);
    expect(await exportsOf(proposalId)).toHaveLength(1);
  });

  it("T60: a client link works without signing in until it expires or is withdrawn", async () => {
    const { proposalId, versionId } = await approvedProposal();
    await createFinalDocument(owner.id, versionId);
    const file = await made(proposalId);
    const [first, second] = [await link(file.id), await link(file.id)];
    const response = await open(first.token);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(sha256(new Uint8Array(await response.arrayBuffer()))).toBe(file.sha256);
    const stored = (await admin.from("client_links").select("*").eq("export_id", file.id)).data!;
    expect(JSON.stringify(stored)).not.toContain(first.token);
    expect(Date.parse(stored[0]!.expires_at) - Date.now()).toBeGreaterThan(29 * 86_400_000);

    const row = stored.find((item) => item.token_hash === sha256(first.token))!;
    expect((await admin.rpc("revoke_client_link", { p_actor_id: other.id, p_link_id: row.id })).error?.message).toBe("NOT_FOUND");
    expect((await admin.rpc("revoke_client_link", { p_actor_id: owner.id, p_link_id: row.id })).error).toBeNull();
    expect((await open(first.token)).status).toBe(410);
    expect((await open(second.token)).status).toBe(200);
    await withDatabase((db) => db.query("update public.client_links set expires_at = now() - interval '1 second' where token_hash = $1", [sha256(second.token)]));
    expect((await open(second.token)).status).toBe(410);
    expect((await open("x".repeat(43))).status).toBe(404);
    for (const token of ["../secret", "", null, 7, ["x".repeat(43)], "x".repeat(2000)]) expect((await open(token)).status).toBe(404);
    for (const client of [other.client, approver.client]) expect((await client.from("client_links").select("id").eq("export_id", file.id)).data).toEqual([]);
  });

  it("T60, T95: a client link answers only its own page, and never repeats or logs the token", async () => {
    const { proposalId, versionId } = await approvedProposal();
    await createFinalDocument(owner.id, versionId);
    const file = await made(proposalId);
    const { token } = await link(file.id);
    const changed = (token[0] === "A" ? "B" : "A") + token.slice(1);
    const foreign: Record<string, string>[] = [{ origin: "https://elsewhere.test" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }];
    for (const headers of foreign) {
      expect((await open(token, headers)).status).toBe(403);
    }
    const bare = linkRequest(token);
    bare.headers.delete("origin");
    expect((await POST(bare)).status).toBe(403);
    // The kind of request another site's form can make.
    expect((await open(token, { "content-type": "text/plain" })).status).toBe(404);

    const good = await open(token);
    expect(good.status).toBe(200);
    expect(good.headers.get("cache-control")).toBe("no-store");
    expect(good.headers.get("referrer-policy")).toBe("no-referrer");
    const refused = [await open(changed), await open(token, { origin: "https://elsewhere.test" })];
    // A stored file that no longer matches its record is not shown.
    const { data: kept } = await admin.storage.from("documents").download(file.storage_path);
    try {
      await admin.storage.from("documents").update(file.storage_path, Buffer.from("%PDF-altered"), { contentType: "application/pdf", cacheControl: "0" });
      const altered = await open(token);
      expect(altered.status).toBe(503);
      refused.push(altered);
    } finally {
      await admin.storage.from("documents").update(file.storage_path, kept!, { contentType: "application/pdf", cacheControl: "0" });
    }
    expect(refused[0]!.status).toBe(404);
    for (const response of [good, ...refused]) expect(JSON.stringify([...response.headers])).not.toContain(token);
    for (const response of refused) expect(await response.text()).not.toContain(token);
    expect(logged.join("\n")).toContain('"event":"document.altered"');
    expect(logged.join("\n")).not.toContain(token);
    expect(logged.join("\n")).not.toContain(changed);
  });
});

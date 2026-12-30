import { beforeAll, describe, expect, it } from "vitest";
import { admin, createProposal, intake, newVisitor, saveVersion, signedInUser, submittedProposal, terms, type TestUser, withDatabase } from "./helpers";

let owner: TestUser, other: TestUser, approver: TestUser;
beforeAll(async () => {
  [owner, other, approver] = await Promise.all([
    signedInUser("restoreowner", "salesperson"), signedInUser("restoreother", "salesperson"), signedInUser("restoreapprover", "approver"),
  ]);
});

const restore = (actor: string, proposalId: string, source: number, expected: number) =>
  admin.rpc("restore_version", { p_actor_id: actor, p_proposal_id: proposalId, p_source_version: source, p_expected_version: expected });
async function versions(id: string, user = owner) {
  const { data, error } = await user.client.from("proposal_versions").select("*").eq("proposal_id", id).order("version_number");
  if (error) throw error;
  return data;
}
/** Version 1 is the intake; versions 2 and 3 have different scopes and confirmed terms. */
async function threeVersions() {
  const id = await createProposal(owner.id);
  const two = await saveVersion(owner.id, id, 1, { p_intake: { ...intake, project_scope: "Second" } });
  const newPrice = [{ ...terms[0]!, value: { currency: "NGN", min_minor: 700000000, max_minor: 700000000 } }, terms[1]!];
  const three = await saveVersion(owner.id, id, 2, { p_intake: { ...intake, project_scope: "Third" }, p_terms: newPrice });
  expect([two.error, three.error]).toEqual([null, null]);
  return id;
}

describe("restoring a version (T106, T107, T108)", () => {
  it("copies the old content into a new version and leaves every old one as it was", async () => {
    const id = await threeVersions();
    const before = await versions(id);
    const { data, error } = await restore(owner.id, id, 1, 3);
    expect(error).toBeNull();
    expect(data).toEqual([{ restored_version: 4, outcome: "restored" }]);
    const after = await versions(id);
    expect(after.slice(0, 3)).toEqual(before);
    expect(after[3]).toMatchObject({ change_kind: "restore", author_id: owner.id, intake: before[0]!.intake, sections: before[0]!.sections });
    const proposal = await owner.client.from("proposals").select("current_version, status").eq("id", id).single();
    expect(proposal.data).toEqual({ current_version: 4, status: "draft" });
    const audit = await owner.client.from("audit_events").select("action, actor_id, details").eq("version_id", after[3]!.id).order("id");
    expect(audit.data).toEqual([
      { action: "version.saved", actor_id: owner.id, details: { version: 4, change: "restore", previous_status: "ready_for_review" } },
      { action: "version.restored", actor_id: owner.id, details: { version: 4, source_version: 1 } },
    ]);
  });

  it("keeps a term confirmed only when the current version confirms the same one", async () => {
    const id = await threeVersions();
    await restore(owner.id, id, 2, 3);
    const latest = (await versions(id))[3]!;
    expect(latest.commercial_terms.map((term: { status: string }) => term.status)).toEqual(["unresolved", "confirmed"]);
    const proposal = await owner.client.from("proposals").select("status").eq("id", id).single();
    expect(proposal.data!.status).toBe("needs_clarification");
  });

  it("refuses a stale request and changes nothing", async () => {
    const id = await threeVersions();
    const { error } = await restore(owner.id, id, 1, 2);
    expect(error?.message).toBe("VERSION_CONFLICT");
    expect(await versions(id)).toHaveLength(3);
  });

  it("creates one version when the same request is repeated or sent twice at once", async () => {
    const id = await threeVersions();
    const results = await Promise.all([restore(owner.id, id, 1, 3), restore(owner.id, id, 1, 3)]);
    expect(results.map((result) => result.data?.[0].outcome).sort()).toEqual(["already_restored", "restored"]);
    expect((await restore(owner.id, id, 1, 3)).data).toEqual([{ restored_version: 4, outcome: "already_restored" }]);
    // A different version from the same out-of-date page is not mistaken for a repeat.
    expect((await restore(owner.id, id, 2, 3)).error?.message).toBe("VERSION_CONFLICT");
    expect(await versions(id)).toHaveLength(4);
  });

  it("adds nothing when the current version already has that content", async () => {
    const id = await threeVersions();
    expect((await restore(owner.id, id, 3, 3)).data).toEqual([{ restored_version: 3, outcome: "unchanged" }]);
    expect((await restore(owner.id, id, 9, 3)).error?.message).toBe("NOT_FOUND");
    expect(await versions(id)).toHaveLength(3);
  });

  it("lets one of a restore and an edit sent at once win", async () => {
    const id = await threeVersions();
    const [restored, edited] = await Promise.all([restore(owner.id, id, 1, 3), saveVersion(owner.id, id, 3)]);
    expect([restored.error?.message, edited.error?.message].filter(Boolean)).toEqual(["VERSION_CONFLICT"]);
    expect(await versions(id)).toHaveLength(4);
  });

  it("refuses everyone but the owner, and cannot be called from a browser", async () => {
    const id = await threeVersions();
    for (const actor of [other.id, approver.id]) expect((await restore(actor, id, 1, 3)).error?.message).toBe("NOT_FOUND");
    for (const client of [owner.client, approver.client, newVisitor()]) {
      const { error } = await client.rpc("restore_version", { p_actor_id: owner.id, p_proposal_id: id, p_source_version: 1, p_expected_version: 3 });
      expect(error?.code).toBe("42501");
    }
    expect(await versions(id, other)).toEqual([]);
    expect(await versions(id)).toHaveLength(3);
  });

  it("T102: an approved or pending approval does not carry over, and the restore stays private", async () => {
    const { proposalId, decision } = await submittedProposal(owner);
    expect((await approver.client.rpc("decide_approval", { ...decision, p_decision: "approved" })).error).toBeNull();
    await saveVersion(owner.id, proposalId, 2, { p_intake: { ...intake, project_scope: "Changed" } });
    expect((await restore(owner.id, proposalId, 2, 3)).data?.[0].outcome).toBe("restored");
    const proposal = await owner.client.from("proposals").select("status").eq("id", proposalId).single();
    expect(proposal.data!.status).toBe("ready_for_review");
    const requests = await owner.client.from("approval_requests").select("version_id, status").eq("proposal_id", proposalId);
    expect(requests.data).toEqual([{ version_id: decision.p_version_id, status: "approved" }]);
    expect((await versions(proposalId, approver)).map((item) => item.version_number)).toEqual([2]);
    const audit = await approver.client.from("audit_events").select("action").eq("proposal_id", proposalId);
    expect(audit.data!.map((item) => item.action)).not.toContain("version.restored");

    const waiting = await submittedProposal(owner);
    expect((await restore(owner.id, waiting.proposalId, 1, 2)).error).toBeNull();
    const late = await approver.client.rpc("decide_approval", { ...waiting.decision, p_decision: "approved" });
    expect(late.error?.message).toBe("STALE_VERSION");
  });

  it("undoes the restore if the audit entry cannot be written", async () => {
    const id = await threeVersions();
    await withDatabase(async (db) => {
      await db.query("begin");
      await db.query("alter table public.audit_events add constraint no_restore check (action <> 'version.restored') not valid");
      await db.query("set local role service_role");
      await expect(db.query("select * from public.restore_version($1, $2, 1, 3)", [owner.id, id])).rejects.toThrow("no_restore");
      await db.query("rollback");
    });
    expect(await versions(id)).toHaveLength(3);
  });
});

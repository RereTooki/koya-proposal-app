import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { admin, createProposal, intake, newVisitor, saveVersion, sections, signedInUser, submittedProposal, terms, type TestUser } from "./helpers";

const tables = ["profiles", "proposals", "proposal_versions", "approval_requests", "audit_events"];
let seller: TestUser, otherSeller: TestUser, approver: TestUser;
let draftId: string;
let submitted: Awaited<ReturnType<typeof submittedProposal>>;

beforeAll(async () => {
  [seller, otherSeller, approver] = await Promise.all([
    signedInUser("seller", "salesperson"), signedInUser("other", "salesperson"), signedInUser("approver", "approver"),
  ]);
  [draftId, submitted] = await Promise.all([createProposal(seller.id), submittedProposal(seller)]);
});

describe("T41 signed-out access (database level)", () => {
  it.each(tables)("%s returns no data", async (table) => {
    const { data, error } = await newVisitor().from(table).select("*").limit(1);
    expect(error?.code).toBe("42501");
    expect(data).toBeNull();
  });
});

describe("T42 another salesperson's proposal (database level)", () => {
  it.each(["proposal_versions", "approval_requests", "audit_events"])("%s is empty by proposal ID", async (table) => {
    const own = await seller.client.from(table).select("id").eq("proposal_id", submitted.proposalId);
    expect(own.data?.length).toBeGreaterThan(0);
    const other = await otherSeller.client.from(table).select("id").eq("proposal_id", submitted.proposalId);
    expect(other.error).toBeNull();
    expect(other.data).toEqual([]);
  });

  it("the proposal is hidden and cannot be edited or submitted", async () => {
    expect((await otherSeller.client.from("proposals").select("id").eq("id", submitted.proposalId)).data).toEqual([]);
    expect((await saveVersion(otherSeller.id, submitted.proposalId, 2)).error?.message).toBe("NOT_FOUND");
    const submit = await otherSeller.client.rpc("submit_for_approval", {
      p_proposal_id: submitted.proposalId, p_version_id: submitted.versionId, p_confirmed_term_ids: [],
    });
    expect(submit.error?.message).toBe("NOT_FOUND");
  });
});

describe("T43 approver access (database level)", () => {
  it("cannot see an unsubmitted draft", async () => {
    expect((await approver.client.from("proposals").select("id").eq("id", draftId)).data).toEqual([]);
    expect((await approver.client.from("proposal_versions").select("id").eq("proposal_id", draftId)).data).toEqual([]);
  });

  it("sees only the submitted version of a submitted proposal", async () => {
    const { data } = await approver.client.from("proposal_versions").select("id").eq("proposal_id", submitted.proposalId);
    expect(data).toEqual([{ id: submitted.versionId }]);
  });
});

describe("T48 direct writes and server-only functions", () => {
  it.each(tables)("a user cannot insert, update or delete %s", async (table) => {
    const column = table === "profiles" || table === "proposals" ? "id" : "proposal_id";
    const value = table === "profiles" ? seller.id : submitted.proposalId;
    // audit_events.id is generated, and writing to it would fail before the permission check.
    const change: Record<string, string> = table === "audit_events" ? { action: "forged" } : { id: randomUUID() };
    const results = await Promise.all([
      seller.client.from(table).insert(change),
      seller.client.from(table).update(change).eq(column, value),
      seller.client.from(table).delete().eq(column, value),
    ]);
    expect(results.map((result) => result.error?.code)).toEqual(["42501", "42501", "42501"]);
  });

  it("a user cannot change their own role, even through their account details", async () => {
    expect((await seller.client.from("profiles").update({ role: "approver" }).eq("id", seller.id)).error?.code).toBe("42501");
    expect((await seller.client.auth.updateUser({ data: { role: "approver" } })).error).toBeNull();
    expect((await seller.client.from("profiles").select("role").eq("id", seller.id).single()).data?.role).toBe("salesperson");
  });

  it("a user cannot call the content functions", async () => {
    const create = await seller.client.rpc("create_proposal", { p_actor_id: seller.id, p_submission_key: randomUUID(), p_intake: intake });
    const save = await seller.client.rpc("save_version", {
      p_actor_id: seller.id, p_proposal_id: draftId, p_expected_version: 1, p_change_kind: "manual_edit",
      p_intake: intake, p_sections: sections, p_terms: terms, p_sources: [], p_flags: [],
    });
    expect([create.error?.code, save.error?.code]).toEqual(["42501", "42501"]);
  });

  it("even the server key cannot rewrite versions or audit history", async () => {
    const version = await admin.from("proposal_versions").update({ content_hash: "x" }).eq("id", submitted.versionId);
    const audit = await admin.from("audit_events").delete().eq("proposal_id", submitted.proposalId);
    expect([version.error?.code, audit.error?.code]).toEqual(["42501", "42501"]);
  });
});

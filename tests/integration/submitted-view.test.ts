import { beforeAll, describe, expect, it } from "vitest";
import { intake, newVisitor, saveVersion, signedInUser, submittedProposal, type TestUser } from "./helpers";

const later = { company_name: "Unsent Company Ltd", client_name: "Unsent Client" };
let seller: TestUser, otherSeller: TestUser, approver: TestUser;
let pendingThenEdited: Awaited<ReturnType<typeof submittedProposal>>;
let approvedThenEdited: Awaited<ReturnType<typeof submittedProposal>>;

const editAfterwards = async (proposalId: string) => {
  const { data, error } = await saveVersion(seller.id, proposalId, 2, { p_intake: { ...intake, ...later } });
  if (error) throw error;
  return data[0].version_id as string;
};
const submissions = (user: TestUser, proposalId: string) =>
  user.client.from("approval_queue").select("version_id, version_number, company_name, client_name, status")
    .eq("proposal_id", proposalId).order("version_number");

beforeAll(async () => {
  [seller, otherSeller, approver] = await Promise.all([
    signedInUser("seller", "salesperson"), signedInUser("other", "salesperson"), signedInUser("approver", "approver"),
  ]);
  [pendingThenEdited, approvedThenEdited] = await Promise.all([submittedProposal(seller), submittedProposal(seller)]);
  const approved = await approver.client.rpc("decide_approval", { ...approvedThenEdited.decision, p_decision: "approved" });
  if (approved.error) throw approved.error;
  await Promise.all([editAfterwards(pendingThenEdited.proposalId), editAfterwards(approvedThenEdited.proposalId)]);
});

describe("T102 (finding F6) a proposal edited after submission", () => {
  it.each([["pending", () => pendingThenEdited], ["approved", () => approvedThenEdited]])(
    "the approver cannot read the later edit through the proposal (was %s)", async (_name, item) => {
      const { data, error } = await approver.client.from("proposals")
        .select("company_name, client_name, status, current_version").eq("id", item().proposalId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

  it("the approver's audit history mentions only the submitted version", async () => {
    const { data } = await approver.client.from("audit_events").select("version_id, action, details").eq("proposal_id", pendingThenEdited.proposalId);
    expect(data?.length).toBeGreaterThan(0);
    expect(new Set(data?.map((row) => row.version_id))).toEqual(new Set([pendingThenEdited.versionId]));
  });

  it("nothing the approver can read contains the later names", async () => {
    const results = await Promise.all(["proposal_versions", "approval_requests", "audit_events", "approval_queue"].map((table) =>
      approver.client.from(table).select("*").eq("proposal_id", pendingThenEdited.proposalId)));
    expect(results.map((result) => result.error)).toEqual([null, null, null, null]);
    expect(results.every((result) => result.data!.length > 0)).toBe(true);
    expect(JSON.stringify(results.map((result) => result.data))).not.toContain("Unsent");
  });

  it("the approver sees the names and version exactly as submitted", async () => {
    const submitted = { version_number: 2, company_name: intake.company_name, client_name: intake.client_name };
    expect((await submissions(approver, pendingThenEdited.proposalId)).data)
      .toEqual([{ ...submitted, version_id: pendingThenEdited.versionId, status: "superseded" }]);
    expect((await submissions(approver, approvedThenEdited.proposalId)).data)
      .toEqual([{ ...submitted, version_id: approvedThenEdited.versionId, status: "approved" }]);
  });

  it("the owner still sees and edits their latest version", async () => {
    const { data } = await seller.client.from("proposals").select("company_name, client_name, current_version").eq("id", pendingThenEdited.proposalId).single();
    expect(data).toEqual({ ...later, current_version: 3 });
  });

  it("the edit becomes visible once it is submitted, beside the earlier submission", async () => {
    const item = await submittedProposal(seller);
    const versionId = await editAfterwards(item.proposalId);
    const submitted = await seller.client.rpc("submit_for_approval", {
      p_proposal_id: item.proposalId, p_version_id: versionId, p_confirmed_term_ids: ["price", "timeline"],
    });
    expect(submitted.error).toBeNull();
    const { data } = await submissions(approver, item.proposalId);
    expect(data?.map((row) => [row.version_number, row.company_name, row.status])).toEqual([
      [2, intake.company_name, "superseded"], [3, later.company_name, "pending"],
    ]);
  });
});

describe("approval_queue follows the existing access rules", () => {
  it("another salesperson sees nothing, and a signed-out visitor is refused", async () => {
    expect((await submissions(otherSeller, pendingThenEdited.proposalId)).data).toEqual([]);
    expect((await newVisitor().from("approval_queue").select("*").limit(1)).error?.code).toBe("42501");
  });

  it("cannot be written to", async () => {
    const change = { company_name: "Forged" };
    const results = await Promise.all([seller, approver].flatMap((user) => [
      user.client.from("approval_queue").insert(change),
      user.client.from("approval_queue").update(change).eq("proposal_id", pendingThenEdited.proposalId),
      user.client.from("approval_queue").delete().eq("proposal_id", pendingThenEdited.proposalId),
    ]));
    expect(results.every((result) => result.error !== null)).toBe(true);
    expect((await submissions(approver, pendingThenEdited.proposalId)).data?.[0]?.company_name).toBe(intake.company_name);
  });
});

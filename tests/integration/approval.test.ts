import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { admin, createProposal, intake, saveVersion, setRole, signedInUser, submittedProposal, terms, withDatabase, type TestUser } from "./helpers";

let seller: TestUser, approver: TestUser, secondApprover: TestUser;

beforeAll(async () => {
  [seller, approver, secondApprover] = await Promise.all([
    signedInUser("seller", "salesperson"), signedInUser("approver", "approver"), signedInUser("approver2", "approver"),
  ]);
});

const proposalStatus = async (id: string) => (await seller.client.from("proposals").select("status").eq("id", id).single()).data?.status;
const requestStatus = async (id: string) => (await seller.client.from("approval_requests").select("status").eq("id", id).single()).data?.status;
const auditActions = async (id: string) =>
  (await seller.client.from("audit_events").select("action").eq("proposal_id", id).order("id")).data?.map((row) => row.action);

describe("T40 self-approval", () => {
  it("a salesperson cannot approve", async () => {
    const item = await submittedProposal(seller);
    const { error } = await seller.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" });
    expect(error?.message).toBe("NOT_ALLOWED");
    expect(await proposalStatus(item.proposalId)).toBe("pending_approval");
  });

  it("an owner who later becomes an approver still cannot approve", async () => {
    const promoted = await signedInUser("promoted", "salesperson");
    const item = await submittedProposal(promoted);
    await setRole(promoted.id, "approver");
    const { error } = await promoted.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" });
    expect(error?.message).toBe("SELF_APPROVAL");
    const row = await promoted.client.from("approval_requests").select("status").eq("id", item.requestId).single();
    expect(row.data?.status).toBe("pending");
  });
});

describe("approval and version integrity (database level)", () => {
  it("records an approval and its audit trail", async () => {
    const item = await submittedProposal(seller);
    const { data, error } = await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" });
    expect(error).toBeNull();
    expect(data).toBe("approved");
    expect(await proposalStatus(item.proposalId)).toBe("approved");
    expect(await auditActions(item.proposalId)).toEqual(["proposal.created", "version.saved", "approval.requested", "approval.approved"]);
  });

  it("T44 rejection needs a comment", async () => {
    const item = await submittedProposal(seller);
    const without = await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "rejected", p_comment: "  " });
    expect(without.error?.message).toBe("COMMENT_REQUIRED");
    const withComment = await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "rejected", p_comment: "Scope is unclear." });
    expect(withComment.error).toBeNull();
    expect(await proposalStatus(item.proposalId)).toBe("rejected");
  });

  it("T45 an edit after approval leaves the new version unapproved", async () => {
    const item = await submittedProposal(seller);
    await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" });
    const saved = await saveVersion(seller.id, item.proposalId, 2);
    expect(saved.error).toBeNull();
    expect(await proposalStatus(item.proposalId)).toBe("ready_for_review");
    expect((await admin.from("approval_requests").select("id").eq("version_id", saved.data![0].version_id)).data).toEqual([]);
  });

  it("T46 an old version cannot be approved after an edit", async () => {
    const item = await submittedProposal(seller);
    expect((await saveVersion(seller.id, item.proposalId, 2)).error).toBeNull();
    const { error } = await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" });
    expect(error?.message).toBe("STALE_VERSION");
    expect(await requestStatus(item.requestId)).toBe("superseded");
  });

  it("a wrong content hash is refused", async () => {
    const item = await submittedProposal(seller);
    const { error } = await approver.client.rpc("decide_approval", { ...item.decision, p_content_hash: "0".repeat(64), p_decision: "approved" });
    expect(error?.message).toBe("STALE_VERSION");
  });

  it("T47 two simultaneous approvals record one decision", async () => {
    const item = await submittedProposal(seller);
    const results = await Promise.all([approver, secondApprover].map((user) =>
      user.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" })));
    expect(results.filter((result) => !result.error)).toHaveLength(1);
    expect(results.find((result) => result.error)?.error?.message).toBe("ALREADY_DECIDED");
    expect((await auditActions(item.proposalId))?.filter((action) => action === "approval.approved")).toHaveLength(1);
  });

  it("T61 a failed audit entry undoes the approval, and a retry then works", async () => {
    const item = await submittedProposal(seller);
    const name = `test_fault_${randomUUID().replaceAll("-", "")}`;
    // The fault affects only this proposal, so tests running alongside are not disturbed.
    await withDatabase((db) => db.query(`
      create function private.${name}() returns trigger language plpgsql as $$ begin raise exception 'simulated audit failure'; end $$;
      create trigger ${name} before insert on public.audit_events for each row
        when (new.proposal_id = '${item.proposalId}') execute function private.${name}();`));
    try {
      const failed = await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" });
      expect(failed.error?.message).toContain("simulated audit failure");
      expect(await requestStatus(item.requestId)).toBe("pending");
      expect(await proposalStatus(item.proposalId)).toBe("pending_approval");
    } finally {
      await withDatabase((db) => db.query(`drop trigger ${name} on public.audit_events; drop function private.${name}();`));
    }
    expect((await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" })).error).toBeNull();
  });
});

describe("saving and submitting (database level)", () => {
  it("T16 the same submission twice creates one proposal", async () => {
    const key = randomUUID();
    const ids = await Promise.all([createProposal(seller.id, key), createProposal(seller.id, key)]);
    expect(ids[0]).toBe(ids[1]);
    const changed = await admin.rpc("create_proposal", { p_actor_id: seller.id, p_submission_key: key, p_intake: { ...intake, company_name: "Other" } });
    expect(changed.error?.message).toBe("KEY_REUSED");
  });

  it("T18 two simultaneous saves keep one and report a conflict", async () => {
    const id = await createProposal(seller.id);
    const results = await Promise.all([saveVersion(seller.id, id, 1), saveVersion(seller.id, id, 1)]);
    expect(results.filter((result) => !result.error)).toHaveLength(1);
    expect(results.find((result) => result.error)?.error?.message).toBe("VERSION_CONFLICT");
  });

  it.each([
    ["no price", { p_terms: [terms[1]] }, "NO_CONFIRMED_PRICE"],
    ["price without a currency", { p_terms: [{ ...terms[0], value: { min_minor: 1, max_minor: 1 } }, terms[1]] }, "INVALID_TERM:price"],
    ["an unconfirmed term", { p_terms: [...terms, { id: "discount", type: "discount", status: "unresolved" }] }, "UNCONFIRMED_TERM:discount"],
    ["an open flag", { p_flags: [{ id: "f1", blocking: true, status: "open" }] }, "OPEN_FLAG:f1"],
    ["a flag dismissed without a reason", { p_flags: [{ id: "f1", blocking: true, status: "dismissed", reason: " " }] }, "OPEN_FLAG:f1"],
    ["no client email", { p_intake: { ...intake, client_email: "" } }, "MISSING_FIELD:client_email"],
  ])("submission is refused with %s", async (_name, changes, blocker) => {
    const id = await createProposal(seller.id);
    const saved = await saveVersion(seller.id, id, 1, changes);
    expect(saved.error).toBeNull();
    expect(saved.data![0].status).toBe("needs_clarification");
    const { error } = await seller.client.rpc("submit_for_approval", {
      p_proposal_id: id, p_version_id: saved.data![0].version_id, p_confirmed_term_ids: ["price", "timeline", "discount"],
    });
    expect(error?.message).toBe("NOT_READY");
    expect(error?.details).toContain(blocker);
  });

  it("T84 submission is refused until every term is ticked", async () => {
    const id = await createProposal(seller.id);
    const saved = await saveVersion(seller.id, id, 1);
    const { error } = await seller.client.rpc("submit_for_approval", {
      p_proposal_id: id, p_version_id: saved.data![0].version_id, p_confirmed_term_ids: ["price"],
    });
    expect(error?.message).toBe("CHECKLIST_INCOMPLETE");
    expect(error?.details).toBe("timeline");
  });
});

import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { settleDetails } from "@/lib/checks/details";
import { readFileSet } from "@/lib/checks/files";
import { createFinalDocument, sha256 } from "@/lib/documents/store";
import type { Flag } from "@/lib/generation/commitments";
import { readStoredIntake } from "@/lib/intake/stored";
import { text } from "../fixtures/files";
import { approver, audit, draft, generate, other, owner, proposal, unchangedBy, useNewOwner, versions, type Made } from "./generation-helpers";
import { admin, filesHash, newVisitor, signedInUser, submittedProposal, submitVersion, withDatabase } from "./helpers";
import { addFile } from "./material-helpers";
import { complete, confirm, dismiss, latest, price, target } from "./section-helpers";

// Needs migration 0010 in the test database. Checks on the details and files, confirmed submission, and withdrawal.

const reason = "The client raised the budget on the call.";
const detailsOf = async (made: Made) => ((await latest(made)).flags as Flag[]).filter((flag) => flag.section === "details");
const refresh = async (made: Made, version: number, flags: unknown[], actor = made.user) => admin.rpc("refresh_checks", { ...target(made, version, actor), p_flags: flags });
/** What the server works out for the newest version and the files in use. */
async function expected(made: Made) {
  const current = await latest(made);
  const found = await readFileSet(made.user.client, made.id);
  return settleDetails({ intake: readStoredIntake(current.intake), files: found!.files, earlier: current.flags });
}
/** A written proposal whose form says ₦5,000,000, with a file that says ₦8,000,000. Version 2. */
async function disagreeing() {
  const made = await draft("good", owner, complete);
  const added = await addFile(owner, made.id, "brief.txt", "txt", text("Budget: 8,000,000 naira"));
  expect((await generate(made)).ok).toBe(true);
  return { made, added };
}
/** Settles everything, so that the newest version can be submitted. Version 5. */
async function ready() {
  const { made, added } = await disagreeing();
  const [flag] = await detailsOf(made);
  expect((await dismiss(made, 2, flag!.id, reason)).error).toBeNull();
  expect((await confirm(made, 3, "price", price)).error).toBeNull();
  expect((await confirm(made, 4, "timeline", { text: "8 weeks" })).error).toBeNull();
  const version = await latest(made);
  return { made, added, versionId: version.id as string, hash: version.content_hash as string };
}

describe("a file that disagrees with the form", () => {
  useNewOwner();

  it("blocks submission, with both values, the filename and the words", async () => {
    const { made } = await disagreeing();
    expect(await detailsOf(made)).toMatchObject([{
      kind: "conflict", blocking: true, status: "open",
      detail: { field: "price", form_value: "₦5,000,000", file_value: "8,000,000 naira", excerpt: "Budget: 8,000,000 naira", files: [{ filename: "brief.txt" }] },
    }]);
    expect((await proposal(made.id)).status).toBe("needs_clarification");
    const refused = await submitVersion(owner, made.id, (await latest(made)).id, []);
    expect(refused.error).toMatchObject({ message: "NOT_READY", details: expect.stringContaining("OPEN_FLAG:details-") });
  });

  it("keeps the explanation with the person and the time, through later changes, and leaves old versions alone", async () => {
    const { made } = await disagreeing();
    const [flag] = await detailsOf(made);
    for (const weak of ["", "!!!!!!!!!!!!!!", "ok"]) expect((await dismiss(made, 2, flag!.id, weak)).error?.message).toBe("REASON_REQUIRED");
    expect((await dismiss(made, 2, flag!.id, reason)).data).toBe(3);
    const settled = (await detailsOf(made))[0]!;
    expect(settled).toMatchObject({ id: flag!.id, status: "dismissed", resolution: "form_kept", reason, dismissed_by: owner.id });
    expect(settled.dismissed_at).toBeTruthy();
    expect((await audit(made.id)).at(-1)).toMatchObject({ action: "flag.dismissed", details: { resolution: "form_kept", reason, form_value: "₦5,000,000", file_value: "8,000,000 naira", filename: "brief.txt" } });
    // Writing one section again, and then all of them, neither loses nor reopens it.
    expect((await generate(made, { version: 3, section: "next_steps" })).ok).toBe(true);
    expect(await detailsOf(made)).toEqual([settled]);
    expect((await generate(made, { version: 4, replaceEdited: true })).ok).toBe(true);
    expect(await detailsOf(made)).toEqual([settled]);
    expect((await versions(made.id))[1]!.flags).toMatchObject([{ id: flag!.id, status: "open" }]);
  });

  it("can update the checks after a file is removed, but never settles one or touches the flags on the text", async () => {
    const { made, added } = await disagreeing();
    const [flag] = await detailsOf(made);
    expect((await refresh(made, 2, [flag])).error?.message).toBe("NO_CHANGES");
    expect((await refresh(made, 2, [{ ...flag, status: "dismissed", reason }])).error?.message).toBe("INVALID_FLAGS");
    expect((await refresh(made, 2, [{ id: "x", section: "pricing", status: "open" }])).error?.message).toBe("INVALID_FLAGS");
    expect((await refresh(made, 2, [], other)).error?.message).toBe("NOT_FOUND");
    expect((await admin.rpc("remove_material", { p_actor_id: owner.id, p_material_id: added.id })).error).toBeNull();
    expect(await expected(made)).toEqual([]);
    expect((await refresh(made, 2, [])).data).toBe(3);
    // The same request again finds the first result. An old page is refused.
    expect((await refresh(made, 2, [])).data).toBe(3);
    expect((await refresh(made, 1, [])).error?.message).toBe("VERSION_CONFLICT");
    expect(await detailsOf(made)).toEqual([]);
    expect((await latest(made)).change_kind).toBe("checks_refresh");
  });
});

describe("submitting exactly what was compared", () => {
  useNewOwner();

  it("is done by the server only, and refuses another version, other files or files that were not compared", async () => {
    const { made, versionId, hash } = await ready();
    const args = { p_actor_id: owner.id, p_proposal_id: made.id, p_version_id: versionId, p_content_hash: hash, p_confirmed_term_ids: ["price", "timeline"], p_files_hash: await filesHash(made.id), p_files_compared: true };
    await unchangedBy(made, async () => {
      for (const client of [owner.client, approver.client, newVisitor()]) expect((await client.rpc("submit_for_approval", args)).error?.code).toBe("42501");
      const refused: [object, string][] = [
        [{ p_actor_id: other.id }, "NOT_FOUND"], [{ p_content_hash: "0".repeat(64) }, "VERSION_CONFLICT"], [{ p_files_hash: "0".repeat(64) }, "FILES_CHANGED"],
        [{ p_files_compared: false }, "FILES_NOT_COMPARED"], [{ p_files_compared: null }, "FILES_NOT_COMPARED"], [{ p_confirmed_term_ids: ["price"] }, "CHECKLIST_INCOMPLETE"],
      ];
      for (const [changes, message] of refused) expect((await admin.rpc("submit_for_approval", { ...args, ...changes })).error?.message).toBe(message);
    });
    const both = await Promise.all([admin.rpc("submit_for_approval", args), admin.rpc("submit_for_approval", args)]);
    expect(both.filter((result) => !result.error)).toHaveLength(1);
    expect(both.find((result) => result.error)!.error!.message).toBe("ALREADY_SUBMITTED");
    const request = (await admin.from("approval_requests").select("*").eq("version_id", versionId).single()).data!;
    expect(request).toMatchObject({ status: "pending", files_hash: args.p_files_hash, compared_files: [{ filename: "brief.txt", status: "ready" }] });
    expect(request.files_compared_at).not.toBeNull();
    expect((await audit(made.id)).slice(-2).map((item) => item.action)).toEqual(["files.compared", "approval.requested"]);
    // The approver reads the filenames and the explanation, but not the file itself.
    expect((await approver.client.from("approval_requests").select("compared_files").eq("id", request.id).single()).data!.compared_files).toMatchObject([{ filename: "brief.txt" }]);
    expect((await approver.client.from("materials").select("id").eq("proposal_id", made.id)).data).toEqual([]);
  });

  it("cannot be approved after the files change, until the owner looks again and submits again", async () => {
    const { made, versionId, hash } = await ready();
    const sent = await submitVersion(owner, made.id, versionId);
    expect(sent.error).toBeNull();
    await addFile(owner, made.id, "late.txt", "txt", text("The office has a blue door."));
    const decide = (p_decision: string, p_comment: string | null = null) => approver.client.rpc("decide_approval", { p_request_id: sent.data, p_version_id: versionId, p_content_hash: hash, p_decision, p_comment });
    expect((await decide("approved")).error?.message).toBe("FILES_CHANGED");
    expect((await proposal(made.id)).status).toBe("pending_approval");
    // The new file agrees with the form, so the checks are the same. A new version is saved all the same.
    expect((await refresh(made, 5, await expected(made))).data).toBe(6);
    expect((await decide("approved")).error?.message).toBe("STALE_VERSION");
    const again = await submitVersion(owner, made.id, (await latest(made)).id);
    expect(again.error).toBeNull();
    expect((await admin.from("approval_requests").select("status, compared_files").eq("id", again.data).single()).data).toMatchObject({ status: "pending", compared_files: [{ filename: "brief.txt" }, { filename: "late.txt" }] });
  });

  it("needs a rejection comment that says something", async () => {
    const item = await submittedProposal(owner);
    for (const [comment, message] of [["", "COMMENT_REQUIRED"], ["!!!!!!!!!!", "COMMENT_TOO_SHORT"], ["12345678", "COMMENT_TOO_SHORT"]]) {
      expect((await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "rejected", p_comment: comment })).error?.message).toBe(message);
    }
    expect((await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "rejected", p_comment: "Wrong price." })).error).toBeNull();
  });
});

describe("withdrawing an approval", () => {
  let second: Awaited<ReturnType<typeof signedInUser>>;
  beforeAll(async () => { second = await signedInUser("genapprover2", "approver"); });
  const withdrawal = "The price was approved by mistake.";
  async function approved() {
    const item = await submittedProposal(owner);
    expect((await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" })).error).toBeNull();
    return item;
  }
  const withdraw = (item: Awaited<ReturnType<typeof submittedProposal>>, changes = {}, as = approver) => as.client.rpc("withdraw_approval", { ...item.decision, p_reason: withdrawal, ...changes });

  it("is for approvers only, with a reason, and only for an approval", async () => {
    const pending = await submittedProposal(owner);
    expect((await withdraw(pending)).error?.message).toBe("NOT_APPROVED");
    const item = await approved();
    expect((await withdraw(item, {}, owner)).error?.message).toBe("NOT_ALLOWED");
    expect((await newVisitor().rpc("withdraw_approval", { ...item.decision, p_reason: withdrawal })).error?.code).toBe("42501");
    for (const p_reason of ["", "ok", "!!!!!!!!!!!!", "1234567890123"]) expect((await withdraw(item, { p_reason })).error?.message).toBe("REASON_REQUIRED");
    expect((await withdraw(item, { p_content_hash: "0".repeat(64) })).error?.message).toBe("STALE_VERSION");
    expect((await proposal(item.proposalId)).status).toBe("approved");
  });

  it("stops the PDF, the link and the email, keeps the decision, and happens once", async () => {
    const item = await approved();
    expect(await createFinalDocument(owner.id, item.versionId)).toEqual({ ok: true });
    const file = (await admin.from("exports").select("id").eq("version_id", item.versionId).single()).data!;
    const link = () => admin.rpc("create_client_link", { p_actor_id: owner.id, p_export_id: file.id, p_token_hash: sha256(randomBytes(32).toString("base64url")) });
    expect((await link()).error).toBeNull();
    const both = await Promise.all([withdraw(item), withdraw(item, {}, second)]);
    expect(both.filter((result) => !result.error)).toHaveLength(1);
    expect(both.find((result) => result.error)!.error!.message).toBe("ALREADY_WITHDRAWN");

    expect((await proposal(item.proposalId)).status).toBe("approval_withdrawn");
    const request = (await admin.from("approval_requests").select("*").eq("id", item.requestId).single()).data!;
    expect(request).toMatchObject({ status: "withdrawn", approver_id: approver.id, withdrawal_reason: withdrawal });
    expect(request.decided_at).not.toBeNull();
    expect((await audit(item.proposalId)).filter(({ action }) => action.startsWith("approval.")).map(({ action }) => action)).toEqual(["approval.requested", "approval.approved", "approval.withdrawn"]);
    expect((await admin.from("client_links").select("revoked_at").eq("export_id", file.id).single()).data!.revoked_at).not.toBeNull();
    expect((await link()).error).not.toBeNull();
    // The stored PDF stays as a record. The page's own route refuses to hand it out (see the browser test).
    expect((await admin.from("exports").select("id").eq("version_id", item.versionId)).data).toEqual([{ id: file.id }]);
    // An old page cannot bring it back, and neither can direct database access.
    expect((await approver.client.rpc("decide_approval", { ...item.decision, p_decision: "approved" })).error?.message).toBe("ALREADY_DECIDED");
    await expect(withDatabase((db) => db.query("update public.approval_requests set status = 'approved' where id = $1", [item.requestId]))).rejects.toThrow("HISTORY_IS_PERMANENT");
  });

  it("leaves a proposal that can be submitted again only as a new version", async () => {
    const item = await approved();
    expect((await withdraw(item)).error).toBeNull();
    expect(await createFinalDocument(owner.id, item.versionId)).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect((await submitVersion(owner, item.proposalId, item.versionId)).error?.message).toBe("ALREADY_SUBMITTED");
    const made = { id: item.proposalId, company: "", user: owner };
    expect((await refresh(made, 2, [])).data).toBe(3);
    expect((await submitVersion(owner, item.proposalId, (await latest(made)).id)).error).toBeNull();
    expect((await proposal(item.proposalId)).status).toBe("pending_approval");
  });

  it("changes nothing else about a permanent decision", async () => {
    const item = await approved();
    for (const change of ["comment = 'changed'", "status = 'rejected'", "status = 'withdrawn', withdrawn_at = now(), withdrawn_by = approver_id, withdrawal_reason = 'A reason', comment = 'changed'"]) {
      await expect(withDatabase((db) => db.query(`update public.approval_requests set ${change} where id = $1`, [item.requestId]))).rejects.toThrow("HISTORY_IS_PERMANENT");
    }
  });
});

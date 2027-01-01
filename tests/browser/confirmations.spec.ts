import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { text } from "../fixtures/files";
import { admin, intake, saveVersion, submitVersion, submittedProposal, terms } from "../integration/helpers";
import { test, expect, type Session } from "./fixtures";

// The last look before something that matters. Cancel must leave everything exactly as it was. Nothing is sent anywhere.

const details = { ...intake, proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "" } };
const dialog = (page: Page) => page.getByRole("dialog");
const cancel = (page: Page) => dialog(page).getByRole("button", { name: "Cancel" }).click();
const requests = async (id: string) => (await admin.from("approval_requests").select("status, version:proposal_versions!inner(proposal_id)").eq("version.proposal_id", id)).data!.map((row) => row.status);
const history = async (id: string) => (await admin.from("audit_events").select("action").eq("proposal_id", id).order("id")).data!.map((row) => row.action);
async function as(page: Page, user: Session, id: string) {
  await page.context().clearCookies();
  await page.context().addCookies(user.cookies);
  await page.goto(`/proposals/${id}`);
}
async function readyProposal(seller: Session, changes: object = {}) {
  const company = `Look ${randomUUID().slice(0, 8)}`;
  const made = await admin.rpc("create_proposal", { p_actor_id: seller.id, p_submission_key: randomUUID(), p_intake: { ...details, company_name: company, ...changes } });
  if (made.error) throw made.error;
  const id = made.data[0].proposal_id as string;
  const saved = await saveVersion(seller.id, id, 1, { p_intake: { ...details, company_name: company, ...changes }, p_terms: terms });
  if (saved.error) throw saved.error;
  return { id, company, versionId: saved.data[0].version_id as string };
}
async function approvedProposal(page: Page, seller: Session, approver: Session, changes: object = {}) {
  const made = await readyProposal(seller, changes);
  const sent = await submitVersion(seller, made.id, made.versionId);
  const version = await admin.from("proposal_versions").select("content_hash").eq("id", made.versionId).single();
  expect((await approver.client.rpc("decide_approval", { p_request_id: sent.data, p_version_id: made.versionId, p_content_hash: version.data!.content_hash, p_decision: "approved", p_comment: null })).error).toBeNull();
  await as(page, seller, made.id);
  await page.getByRole("button", { name: /^Create the final PDF/ }).click();
  await expect(page.getByRole("link", { name: "Download PDF" })).toBeVisible({ timeout: 30_000 });
  return made;
}

test("submission shows a summary, and Cancel creates no request", async ({ page, seller }) => {
  const made = await readyProposal(seller);
  await as(page, seller, made.id);
  const panel = page.getByRole("region", { name: "Submit for approval" });
  for (const box of await panel.getByRole("checkbox").all()) await box.check();
  const button = panel.getByRole("button", { name: "Submit for approval" });
  await button.click();
  for (const words of [made.company, "Amara Cole", "₦5,000,000", "8 weeks", "No supporting files."]) await expect(dialog(page)).toContainText(words);
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  await cancel(page);
  await expect(dialog(page)).toHaveCount(0);
  expect(await requests(made.id)).toEqual([]);
  // The ticks are still there. Escape is the same as Cancel, and two quick presses submit once.
  await button.click();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await button.click();
  await dialog(page).getByRole("button", { name: "Confirm submission" }).dblclick();
  await expect(page.getByText("Waiting for an approver.")).toBeVisible({ timeout: 20_000 });
  expect(await requests(made.id)).toEqual(["pending"]);
});

test("a file that disagrees must be explained, and the files compared, before submission", async ({ page, seller, approver }) => {
  test.setTimeout(150_000);
  const made = await readyProposal(seller);
  await as(page, seller, made.id);
  await page.getByLabel("Add files").setInputFiles([{ name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from(text("Budget: 8,000,000 naira")) }]);
  await expect(page.getByText("Read successfully")).toBeVisible({ timeout: 30_000 });
  // The saved checks are older than the file, so submission waits.
  const checks = page.getByRole("region", { name: "Checks on the details and files" });
  await expect(page.getByRole("region", { name: "Submit for approval" })).toHaveCount(0);
  await checks.getByRole("button", { name: "Update the checks" }).click();
  const conflict = checks.getByRole("list", { name: "Checks to settle" }).getByRole("listitem");
  for (const words of ["₦5,000,000", "8,000,000 naira", "brief.txt", "Budget: 8,000,000 naira"]) await expect(conflict).toContainText(words, { timeout: 20_000 });
  await expect(conflict.getByRole("link", { name: "Correct the form" })).toBeVisible();
  await conflict.getByRole("button", { name: /^Keep the form value and explain/ }).click();
  await conflict.getByRole("textbox").fill("ok");
  await conflict.getByRole("button", { name: "Save and keep the form value" }).click();
  await expect(conflict).toContainText("Nothing was saved.");
  await conflict.getByRole("textbox").fill("The client lowered the budget on the call.");
  await conflict.getByRole("button", { name: "Save and keep the form value" }).click();
  await expect(checks.getByRole("list", { name: "Settled checks" })).toContainText("The client lowered the budget on the call.", { timeout: 20_000 });

  const panel = page.getByRole("region", { name: "Submit for approval" });
  for (const box of await panel.getByRole("checkbox", { name: /^I have checked/ }).all()) await box.check();
  await expect(panel.getByRole("button", { name: "Submit for approval" })).toBeDisabled();
  await panel.getByRole("checkbox", { name: /compared them with the form/ }).check();
  await panel.getByRole("button", { name: "Submit for approval" }).click();
  await expect(dialog(page)).toContainText("The client lowered the budget on the call.");
  await dialog(page).getByRole("button", { name: "Confirm submission" }).click();
  await expect(page.getByText("Waiting for an approver.")).toBeVisible({ timeout: 20_000 });

  // The approver reads both values, the filename and the explanation, on the page and before deciding.
  await as(page, approver, made.id);
  const seen = page.getByRole("region", { name: "Checks on the details and files" });
  for (const words of ["₦5,000,000", "8,000,000 naira", "brief.txt", "The form value was kept.", "The client lowered the budget on the call.", "confirmed comparing these files"]) await expect(seen).toContainText(words);
  await page.getByRole("button", { name: /^Approve version/ }).click();
  for (const words of ["brief.txt", "8,000,000 naira", "The client lowered the budget on the call."]) await expect(dialog(page)).toContainText(words);
  await cancel(page);
  expect(await requests(made.id)).toEqual(["pending"]);
});

test("changing the price ends the explanation given for it, and correcting it to agree is recorded for the approver", async ({ page, seller, approver }) => {
  test.setTimeout(150_000);
  const made = await readyProposal(seller);
  await as(page, seller, made.id);
  await page.getByLabel("Add files").setInputFiles([{ name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from(text("Budget: 8,000,000 naira")) }]);
  await expect(page.getByText("Read successfully")).toBeVisible({ timeout: 30_000 });
  const checks = page.getByRole("region", { name: "Checks on the details and files" });
  const open = checks.getByRole("list", { name: "Checks to settle" });
  const settled = checks.getByRole("list", { name: "Settled checks" });
  await checks.getByRole("button", { name: "Update the checks" }).click();
  await open.getByRole("button", { name: /^Keep the form value and explain/ }).click({ timeout: 20_000 });
  await open.getByRole("textbox").fill("The client lowered the budget on the call.");
  await open.getByRole("button", { name: "Save and keep the form value" }).click();
  await expect(settled).toContainText("The client lowered the budget on the call.", { timeout: 20_000 });

  const changePrice = async (amount: string, version: number) => {
    await page.goto(`/proposals/${made.id}/edit`);
    await page.locator("#price_min").fill(amount);
    await page.getByRole("button", { name: "Save new version" }).click();
    await page.waitForURL(`**?saved=${version}`, { timeout: 20_000 });
  };
  // Another price that still disagrees: the old reason was not about it.
  await changePrice("6,000,000", 5);
  await expect(open).toContainText("₦6,000,000");
  await expect(settled).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Submit for approval" })).toHaveCount(0);
  await changePrice("8,000,000", 6);
  await expect(open).toHaveCount(0);
  await expect(settled).toContainText("The form was changed.");

  // The Pricing section here was typed by hand, so the app will not confirm the new price until it is rebuilt.
  await page.getByRole("button", { name: "Confirm this price" }).click();
  await expect(page.getByRole("region", { name: "Price and timeline" }).getByRole("alert")).toContainText("Rebuild that section first");
  await page.getByRole("button", { name: "Rebuild Pricing" }).click();
  await page.getByRole("button", { name: "Yes, replace the text" }).click();
  await expect(page.getByText("Proposed price: ₦8,000,000")).toBeVisible({ timeout: 40_000 });
  await expect(settled).toContainText("The form was changed.");
  await page.getByRole("button", { name: "Confirm this price" }).click();
  const panel = page.getByRole("region", { name: "Submit for approval" });
  await expect(panel).toBeVisible({ timeout: 20_000 });
  for (const box of await panel.getByRole("checkbox").all()) await box.check();
  await panel.getByRole("button", { name: "Submit for approval" }).click();
  await dialog(page).getByRole("button", { name: "Confirm submission" }).click();
  await expect(page.getByText("Waiting for an approver.")).toBeVisible({ timeout: 20_000 });
  await as(page, approver, made.id);
  for (const words of ["The form was changed.", "It was: ₦6,000,000", "brief.txt"]) await expect(settled).toContainText(words);
});

test("approving and rejecting can each be cancelled, with nothing recorded and the comment kept", async ({ page, seller, approver }) => {
  const made = await submittedProposal(seller);
  await as(page, approver, made.proposalId);
  const before = await history(made.proposalId);
  const comment = page.getByLabel("Comment (required to reject)");
  await page.getByRole("button", { name: /^Approve version/ }).click();
  for (const words of ["Test Harbour Ltd", "Amara Cole", "An order tracking portal."]) await expect(dialog(page)).toContainText(words);
  await cancel(page);
  await comment.fill("!!!!!!!!!");
  await page.getByRole("button", { name: "Reject" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator("main [role=alert]")).toContainText("Say what has to change");
  await comment.fill("Describe the handover.");
  await page.getByRole("button", { name: "Reject" }).click();
  await expect(dialog(page)).toContainText("Describe the handover.");
  await cancel(page);
  await expect(comment).toHaveValue("Describe the handover.");
  expect(await requests(made.proposalId)).toEqual(["pending"]);
  expect(await history(made.proposalId)).toEqual(before);
  await page.getByRole("button", { name: "Reject" }).click();
  await dialog(page).getByRole("button", { name: "Confirm Rejection" }).click();
  await expect(page.getByRole("region", { name: "Decision" })).toContainText("rejected", { timeout: 20_000 });
});

test("an email and a client link can be cancelled with nothing made, and an address is questioned but not changed", async ({ page, seller, approver, request }) => {
  test.setTimeout(150_000);
  const made = await approvedProposal(page, seller, approver, { client_email: "amara@gmial.com" });
  const panel = page.getByRole("region", { name: "Email to the client" });
  await expect(panel).toContainText("amara@gmail.com");
  await panel.getByRole("checkbox", { name: /I have checked the recipient/ }).check();
  await panel.getByRole("button", { name: "Send to client" }).click();
  for (const words of ["cannot be recalled", "amara@gmial.com", made.company, "2, approved", ".pdf"]) await expect(dialog(page)).toContainText(words);
  await cancel(page);
  expect((await admin.from("deliveries").select("id").eq("proposal_id", made.id)).data).toEqual([]);
  const calls = (await (await request.get("http://127.0.0.1:3103/calls")).json()) as { body: { subject: string } }[];
  expect(calls.filter((call) => call.body.subject.includes(made.company))).toEqual([]);

  await page.getByRole("button", { name: "Create client link" }).click();
  for (const words of ["30 days", "You can withdraw it", "Anyone who has the link"]) await expect(dialog(page)).toContainText(words);
  await cancel(page);
  expect((await admin.from("client_links").select("id").eq("proposal_id", made.id)).data).toEqual([]);
});

test("an approver withdraws an approval, and the document can no longer be used", async ({ page, seller, approver }) => {
  test.setTimeout(150_000);
  const made = await approvedProposal(page, seller, approver);
  const download = (await page.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!;
  await as(page, approver, made.id);
  const panel = page.getByRole("region", { name: "Withdraw this approval" });
  await panel.getByLabel("Reason (required)").fill("The price was approved by mistake.");
  await panel.getByRole("button", { name: "Withdraw approval" }).click();
  await cancel(page);
  expect(await requests(made.id)).toEqual(["approved"]);
  await panel.getByRole("button", { name: "Withdraw approval" }).click();
  await dialog(page).getByRole("button", { name: "Confirm Withdrawal" }).click();
  await expect(page.getByRole("region", { name: "Decision" })).toContainText("withdrawn", { timeout: 20_000 });
  expect(await requests(made.id)).toEqual(["withdrawn"]);

  await as(page, seller, made.id);
  await expect(page.getByRole("region", { name: "Decision" })).toContainText("The price was approved by mistake.");
  for (const name of ["Send to client", "Create client link"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  expect((await page.request.get(download, { maxRedirects: 0 })).status()).toBe(409);
  await page.getByRole("button", { name: "Prepare a new version" }).click();
  await expect(page.getByRole("region", { name: "Submit for approval" })).toBeVisible({ timeout: 20_000 });
});

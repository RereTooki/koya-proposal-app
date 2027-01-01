import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { admin, saveVersion, submittedProposal, intake, submitVersion } from "../integration/helpers";
import { signedEvent } from "../fixtures/webhook";
import { test, expect, type Session } from "./fixtures";

// Email on screen: the real app, database and storage, with a pretend Resend server. Nothing is sent anywhere.

const stub = "http://127.0.0.1:3103/calls";
type Call = { key: string; body: { subject: string; to: string[]; text: string } };

async function approved(page: Page, seller: Session, approver: Session, marker = "") {
  const made = await submittedProposal(seller);
  const company = `Send ${marker ? `[[mail:${marker}]] ` : ""}${randomUUID().slice(0, 8)}`;
  expect((await approver.client.rpc("decide_approval", { ...made.decision, p_decision: "rejected", p_comment: "Rename the company." })).error).toBeNull();
  const saved = await saveVersion(seller.id, made.proposalId, 2, { p_intake: { ...intake, company_name: company } });
  if (saved.error) throw saved.error;
  const versionId: string = saved.data[0].version_id;
  const submitted = await submitVersion(seller, made.proposalId, versionId, ["price", "timeline"]);
  if (submitted.error) throw submitted.error;
  const version = await seller.client.from("proposal_versions").select("content_hash").eq("id", versionId).single();
  expect((await approver.client.rpc("decide_approval", { p_request_id: submitted.data, p_version_id: versionId, p_content_hash: version.data!.content_hash, p_decision: "approved", p_comment: null })).error).toBeNull();
  // The final PDF is made with the app's own button.
  await page.goto(`/proposals/${made.proposalId}`);
  const documents = page.getByRole("region", { name: "Approved document" });
  await documents.getByRole("button", { name: /^Create the final PDF/ }).click();
  await expect(documents.getByRole("link", { name: "Download PDF" })).toBeVisible({ timeout: 30_000 });
  return { id: made.proposalId, company, versionId };
}
const panel = (page: Page) => page.getByRole("region", { name: "Email to the client" });
const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** Serious accessibility faults that an automatic checker can see. */
async function faults(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  return result.violations.map((item) => `${item.id}: ${item.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}
async function confirmAndSend(page: Page) {
  const send = panel(page).getByRole("button", { name: "Send to client" });
  await expect(send).toBeDisabled();
  await panel(page).getByRole("checkbox", { name: "I have checked the recipient and the attachment" }).check();
  await send.click();
  // Two quick presses must still send once.
  await page.getByRole("dialog").getByRole("button", { name: "Confirm and Send" }).dblclick();
}

test("T56, T87, T89: preview, one send, Accepted, then Delivered by a signed event", async ({ page, context, seller, approver, request }) => {
  test.setTimeout(150_000);
  await context.addCookies(seller.cookies);
  const made = await approved(page, seller, approver);
  await page.goto(`/proposals/${made.id}`);
  const preview = panel(page).getByLabel("Email preview");
  await expect(preview).toContainText(intake.client_email);
  // The seller's sign-in address is made up, so replies go to the configured one.
  await expect(preview).toContainText("replies@example.com");
  await expect(preview).not.toContainText(seller.email);
  await expect(preview).toContainText(`Proposal for ${made.company}`);
  await expect(preview).toContainText(".pdf");
  await expect(preview).toContainText("[secure link, created when you send]");
  expect(await faults(page)).toEqual([]);
  await confirmAndSend(page);
  await expect(panel(page)).toContainText("Accepted by Resend. Delivery is not yet confirmed", { timeout: 30_000 });
  await expect(panel(page).getByRole("button", { name: "Send to client" })).toHaveCount(0);
  const calls = ((await (await request.get(stub)).json()) as Call[]).filter((call) => call.body.subject === `Proposal for ${made.company}`);
  expect(calls).toHaveLength(1);
  expect(await faults(page)).toEqual([]);

  const { data } = await admin.from("deliveries").select("id, provider_id").eq("proposal_id", made.id).single();
  const event = signedEvent("email.delivered", { email_id: data!.provider_id, tags: { delivery_id: data!.id } });
  // No sign-in and no redirect: the signature is what counts.
  const posted = await request.post("/api/webhooks/resend", { headers: event.headers, data: event.body, maxRedirects: 0 });
  expect(posted.status()).toBe(200);
  await page.reload();
  await expect(panel(page)).toContainText("Delivered to the recipient's mail server");
  await expect(page.getByText("Email delivered", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await fitsWidth(page)).toBe(true);
});

test("T57, T55: an unknown outcome is retried safely; a refusal is shown with its reason", async ({ page, context, seller, approver }) => {
  test.setTimeout(150_000);
  await context.addCookies(seller.cookies);
  const lost = await approved(page, seller, approver, "drop");
  await page.goto(`/proposals/${lost.id}`);
  await confirmAndSend(page);
  await expect(panel(page)).toContainText("Unknown: we could not confirm whether it was sent", { timeout: 30_000 });
  await expect(panel(page).getByRole("button", { name: "Send to client" })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Retry safely" }).click();
  await expect(panel(page)).toContainText("Accepted by Resend", { timeout: 30_000 });
  await expect(panel(page)).toContainText("attempt 2");

  const refused = await approved(page, seller, approver, "reject");
  await page.goto(`/proposals/${refused.id}`);
  await confirmAndSend(page);
  await expect(panel(page)).toContainText("Not sent", { timeout: 30_000 });
  await expect(panel(page)).toContainText("Resend refused the email");
  await expect(panel(page).getByRole("button", { name: "Send to client" })).toBeVisible();
  expect(await faults(page)).toEqual([]);
});

test("the approver sees the delivery but cannot send, and an unset email says so", async ({ page, context, seller, approver }) => {
  test.setTimeout(150_000);
  await context.addCookies(seller.cookies);
  const made = await approved(page, seller, approver);
  await page.goto(`http://localhost:3102/proposals/${made.id}`);
  await expect(panel(page)).toContainText("Email is not set up");
  await expect(panel(page).getByRole("button", { name: "Send to client" })).toHaveCount(0);
  await page.goto(`/proposals/${made.id}`);
  await confirmAndSend(page);
  await expect(panel(page)).toContainText("Accepted by Resend", { timeout: 30_000 });
  await context.clearCookies();
  await context.addCookies(approver.cookies);
  await page.goto(`/proposals/${made.id}`);
  await expect(panel(page)).toContainText(intake.client_email);
  await expect(panel(page).getByRole("button")).toHaveCount(0);
  await expect(panel(page).getByText("Record what you checked")).toHaveCount(0);
  expect(await faults(page)).toEqual([]);
});

test("T41, T81, T97: the scheduled task and the webhook refuse callers without their secret", async ({ request }) => {
  expect((await request.get("/api/cron/daily", { maxRedirects: 0 })).status()).toBe(401);
  expect((await request.post("/api/webhooks/resend", { data: "{}", maxRedirects: 0 })).status()).toBe(401);
});

test("accessibility of the main pages", async ({ page, context, seller, approver }) => {
  test.setTimeout(150_000);
  await page.goto("/login");
  expect(await faults(page), "sign in").toEqual([]);
  await context.addCookies(seller.cookies);
  for (const path of ["/dashboard", "/proposals/new"]) {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    expect(await faults(page), path).toEqual([]);
  }
  const pending = await submittedProposal(seller);
  await context.clearCookies();
  await context.addCookies(approver.cookies);
  await page.goto(`/proposals/${pending.proposalId}`);
  await expect(page.locator("main")).toBeVisible();
  expect(await faults(page), "approver's review").toEqual([]);
});

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Browser, Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { docx, pdf, text } from "../fixtures/files";
import { admin, intake } from "../integration/helpers";
import { test as base, expect, signIn, type Session } from "./fixtures";

// Supporting files, approval and documents on screen: the real app, database and storage, with a pretend Claude server.

const details = { ...intake, proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "INTERNAL-NOTE only" } };
const fact = "The warehouse ships 340 orders each week.";

const test = base.extend<{ owner: Session; reviewer: Page }>({
  owner: async ({ browser, baseURL, context }, provide) => {
    const user = await signIn(browser as Browser, baseURL!, "flowowner", "salesperson");
    await context.addCookies(user.cookies);
    await provide(user);
  },
  reviewer: async ({ browser, baseURL, approver }, provide) => {
    const context = await browser.newContext({ baseURL });
    await context.addCookies(approver.cookies);
    await provide(await context.newPage());
    await context.close();
  },
});

async function draft(user: Session) {
  const company = `Flow ${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: user.id, p_submission_key: randomUUID(), p_intake: { ...details, company_name: company } });
  if (error) throw error;
  return { id: data[0].proposal_id as string, company };
}
const file = (name: string, bytes: Uint8Array) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(bytes) });
const item = (page: Page, name: string) => page.getByRole("listitem", { name });
const pdfText = async (bytes: Buffer) => (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true })).text.replace(/\s+/g, " ");
const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function submit(page: Page) {
  const panel = page.getByRole("region", { name: "Submit for approval" });
  const button = panel.getByRole("button", { name: "Submit for approval" });
  await expect(button).toBeDisabled();
  for (const box of await panel.getByRole("checkbox").all()) await box.check();
  await button.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm submission" }).click();
  await expect(page.getByText("Waiting for an approver.")).toBeVisible();
}
/** The price and timeline are confirmed with the app's own controls. */
async function confirmTerms(page: Page) {
  for (const name of ["price", "timeline"]) {
    await page.getByRole("button", { name: `Confirm this ${name}` }).click();
    await expect(page.getByRole("button", { name: `Withdraw ${name} confirmation` })).toBeEnabled({ timeout: 20_000 });
  }
}

test("T03, T05, T44, T50, T51, T54: files, generation, rejection, correction, approval, PDF and client link", async ({ page, owner, reviewer, browser, baseURL }) => {
  test.setTimeout(150_000);
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);

  await page.getByLabel("Add files").setInputFiles([
    file("facts.txt", text(fact)), file("brief.docx", docx(["Staff: 12."])), file("scan.pdf", await pdf([])), file("photo.png", text("x")),
  ]);
  // Four files are sent one after another, and the list follows when they are done.
  await expect(page.locator("main [role=alert]")).toContainText("photo.png: Only PDF, Word", { timeout: 45_000 });
  await expect(item(page, "facts.txt")).toContainText("Read successfully", { timeout: 20_000 });
  await expect(item(page, "brief.docx")).toContainText("Word document");
  await expect(item(page, "brief.docx")).toContainText("Read successfully");
  await expect(item(page, "scan.pdf")).toContainText("Not read. No readable text");
  await expect(page.locator("main [role=alert]")).toContainText("photo.png: Only PDF, Word");
  await expect(item(page, "photo.png")).toHaveCount(0);
  await expect(item(page, "facts.txt")).toContainText("Not used in the current text");

  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByText("The text was generated and saved as version 2.")).toBeVisible({ timeout: 45_000 });
  const sources = page.getByRole("group", { name: "Sources from supporting files" });
  await expect(sources).toContainText(`facts.txt: “${fact}”`);
  await expect(sources).toContainText("Quotation found in the file");
  await expect(sources).toContainText("does not show that the statement reads them correctly");
  await expect(item(page, "facts.txt")).toContainText("Quoted in the current text");
  await expect(item(page, "scan.pdf")).not.toContainText("Quoted");

  await confirmTerms(page);
  await submit(page);

  await reviewer.goto("/dashboard");
  await reviewer.getByRole("searchbox").fill(made.company);
  await reviewer.getByRole("searchbox").press("Enter");
  await reviewer.getByRole("link", { name: made.company }).click();
  await expect(reviewer.getByRole("group", { name: "Sources from supporting files" })).toContainText(fact);
  await expect(reviewer.getByRole("region", { name: "Supporting files" })).toHaveCount(0);
  const reject = reviewer.getByRole("button", { name: "Reject" });
  await expect(reject).toBeDisabled();
  await reviewer.getByLabel("Comment (required to reject)").fill("Please describe the handover.");
  await reject.click();
  await reviewer.getByRole("dialog").getByRole("button", { name: "Confirm Rejection" }).click();
  await expect(reviewer.getByRole("region", { name: "Decision" })).toContainText("rejected");

  await page.reload();
  await expect(page.getByRole("region", { name: "Decision" })).toContainText("Please describe the handover.");
  const next = page.getByRole("region", { name: "Next Steps", exact: true });
  await next.getByRole("button", { name: "Edit" }).click();
  await next.getByRole("textbox").fill("Reply to agree. We will arrange a handover session.");
  await next.getByRole("button", { name: /^Save/ }).click();
  await submit(page);

  await reviewer.reload();
  await reviewer.goto(`/proposals/${made.id}`);
  await reviewer.getByRole("button", { name: /^Approve version/ }).click();
  await reviewer.getByRole("dialog").getByRole("button", { name: "Confirm Approval" }).click();
  await expect(reviewer.getByRole("region", { name: "Decision" })).toContainText("approved");

  await page.reload();
  const documents = page.getByRole("region", { name: "Approved document" });
  await documents.getByRole("button", { name: /^Create the final PDF/ }).click();
  const downloadLink = documents.getByRole("link", { name: "Download PDF" });
  await expect(downloadLink).toBeVisible({ timeout: 30_000 });
  await expect(documents).toContainText("sends nothing");

  const [download] = await Promise.all([page.waitForEvent("download"), downloadLink.click()]);
  const final = await pdfText(await readFile(await download.path()));
  expect(final).toContain("handover session");
  expect(final).toContain("₦5,000,000");
  expect(final).not.toContain("DRAFT");
  expect(final).not.toContain("INTERNAL-NOTE");
  expect(final).not.toContain(fact);

  const preview = await page.request.get(`/proposals/${made.id}/versions/2/draft`);
  expect(preview.headers()["content-type"]).toBe("application/pdf");
  expect(await pdfText(await preview.body())).toContain("DRAFT");

  await documents.getByRole("button", { name: "Create client link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create link" }).click();
  const address = await documents.getByRole("textbox").inputValue();
  expect(address).toMatch(/\/d\/#[A-Za-z0-9_-]{43}$/);
  const client = await browser.newContext({ baseURL });
  const reader = await client.newPage();
  const [opened] = await Promise.all([reader.waitForResponse((response) => response.request().method() === "POST"), reader.goto(address)]);
  expect(opened.status()).toBe(200);
  expect(await pdfText(await opened.body())).toContain("handover session");
  // Signed out, the app's own download and preview addresses give nothing.
  expect((await client.request.get((await downloadLink.getAttribute("href"))!, { maxRedirects: 0 })).status()).not.toBe(200);
  await documents.getByRole("button", { name: "Withdraw" }).click();
  await expect(documents).toContainText("revoked");
  await (await client.newPage()).goto(address).then(async (response) => expect(response!.status()).toBe(200));
  await expect(client.pages().at(-1)!.getByRole("status")).toContainText("expired or been withdrawn");
  await client.close();
});

test("another salesperson gets nothing, and the file list fits a phone", async ({ page, owner, otherSeller, browser, baseURL }) => {
  const made = await draft(owner);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/proposals/${made.id}`);
  await page.getByLabel("Add files").setInputFiles([file(`${"long-name-".repeat(10)}.md`, text("# Notes"))]);
  await expect(page.getByText("Read successfully")).toBeVisible({ timeout: 30_000 });
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Read successfully")).toHaveCount(0);

  const context = await browser.newContext({ baseURL });
  await context.addCookies(otherSeller.cookies);
  const theirs = await context.newPage();
  expect((await theirs.goto(`/proposals/${made.id}`))!.status()).toBe(404);
  expect((await theirs.request.get(`/proposals/${made.id}/versions/1/draft`)).status()).toBe(404);
  await context.close();
});

test("T46: an approver with an old tab cannot approve a version the owner has changed", async ({ page, owner, reviewer }) => {
  // Slow, not stuck: it took 44 seconds of the usual 45 on 31 December (F54), and now has two more dialogs.
  test.setTimeout(120_000);
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByText("The text was generated and saved as version 2.")).toBeVisible({ timeout: 45_000 });
  await confirmTerms(page);
  await submit(page);
  await reviewer.goto(`/proposals/${made.id}`);
  const approve = reviewer.getByRole("button", { name: /^Approve version/ });
  await expect(approve).toBeEnabled();

  const next = page.getByRole("region", { name: "Next Steps", exact: true });
  await next.getByRole("button", { name: "Edit" }).click();
  await next.getByRole("textbox").fill("Reply to agree. This wording is newer.");
  await next.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByRole("region", { name: "Submit for approval" })).toBeVisible({ timeout: 20_000 });

  await approve.click();
  await reviewer.getByRole("dialog").getByRole("button", { name: "Confirm Approval" }).click();
  await expect(reviewer.getByText("can no longer be decided")).toBeVisible({ timeout: 20_000 });
  await expect(reviewer.getByRole("button", { name: /^Approve version/ })).toHaveCount(0);
  const { data } = await admin.from("approval_requests").select("status, version:proposal_versions!inner(proposal_id)").eq("version.proposal_id", made.id);
  expect(data!.map((row) => row.status)).toEqual(["superseded"]);
});

test("T13: a price without a currency is kept as a draft and cannot be submitted", async ({ page, owner }) => {
  test.setTimeout(120_000);
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: owner.id, p_submission_key: randomUUID(),
    p_intake: { ...details, company_name: `Flow ${randomUUID().slice(0, 8)}`, estimated_pricing: { type: "fixed", currency: "", min_minor: 500000000, max_minor: 500000000, note: "" } } });
  if (error) throw error;
  await page.goto(`/proposals/${data[0].proposal_id}`);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByText("The text was generated and saved as version 2.")).toBeVisible({ timeout: 30_000 });
  // There is no price to confirm without a currency, and submission is closed.
  await expect(page.getByRole("button", { name: "Confirm this price" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Submit for approval" })).toHaveCount(0);
  await expect(page.getByText(/price/i).first()).toBeVisible();
});

test("T70: markup inside a supporting file and its name is shown as text", async ({ page, owner }) => {
  test.setTimeout(120_000);
  let ran = false;
  page.on("dialog", (dialog) => { ran = true; void dialog.dismiss(); });
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  const markup = "<img src=x onerror=alert(1)><script>alert(2)</script> ships daily.";
  await page.getByLabel("Add files").setInputFiles([file("<b>notes.txt", text(markup))]);
  await expect(page.getByRole("region", { name: "Supporting files" }).getByText("Read successfully")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByRole("group", { name: "Sources from supporting files" })).toContainText(markup, { timeout: 30_000 });
  await expect(page.locator("main img[src='x'], main b")).toHaveCount(0);
  expect(ran).toBe(false);
});

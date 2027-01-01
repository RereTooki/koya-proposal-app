import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { admin, intake, saveVersion, submittedProposal, type TestUser, withDatabase } from "../integration/helpers";
import { test, expect, signIn, type Session } from "./fixtures";

// The tests share one set of records, so they run in one worker.
test.describe.configure({ mode: "default" });

// Letters only. A digit here could match the numbers in the company names, and then "company 07" finds all of them.
const tag = `zq${randomUUID().slice(0, 8).replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)]!)}`;
const script = `<script>window.hacked=1</script> ${tag}`;
const sql = `Robert'); DROP TABLE proposals;-- ${tag}`;
const numbered = Array.from({ length: 21 }, (_, i) => `Company ${String(i + 1).padStart(2, "0")} ${tag}`);
let owner: Session, submitter: Session;
let submittedId = "";

async function create(user: TestUser, company: string) {
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: user.id, p_submission_key: randomUUID(), p_intake: { ...intake, company_name: company } });
  if (error) throw error;
  return data[0].proposal_id as string;
}

test.beforeAll(async ({ browser }, info) => {
  const baseURL = info.project.use.baseURL!;
  [owner, submitter] = await Promise.all([signIn(browser, baseURL, `dashowner${tag}`, "salesperson"), signIn(browser, baseURL, `dashsubmitter${tag}`, "salesperson")]);
  // One at a time, so "last updated" runs in a known order: the script name is newest.
  for (const company of [...numbered, sql, script]) await create(owner, company);
  submittedId = (await submittedProposal(submitter)).proposalId;
  const later = await saveVersion(submitter.id, submittedId, 2, { p_intake: { ...intake, company_name: `Unsent ${tag}` } });
  if (later.error) throw later.error;
});

const box = (page: Page) => page.getByRole("searchbox");
const rows = (page: Page) => page.locator("main tbody tr");
const companies = (page: Page) => page.locator("main tbody tr td:first-child").allInnerTexts();
const pager = (page: Page) => page.getByRole("navigation", { name: "Pages" });
async function search(page: Page, text: string) {
  await box(page).fill(text);
  await page.getByRole("button", { name: "Search" }).click();
}
async function open(page: Page, user: Session, path = "/dashboard") {
  await page.context().addCookies(user.cookies);
  await page.goto(path);
}

test("T109 search finds by company or client, keeps the text, and can be cleared", async ({ page }) => {
  await open(page, owner);
  await expect(page.getByRole("link", { name: "New proposal" })).toBeVisible();
  await search(page, `  company   07 ${tag} `);
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("#result-count")).toHaveText("1 matching proposal");
  await expect(box(page)).toHaveValue(`company 07 ${tag}`);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole("link", { name: "Clear", exact: true }).click();
  await expect(box(page)).toHaveValue("");
  await expect(page.locator("#result-count")).toContainText("23 proposals");
  await search(page, `amara ${tag}`);
  await expect(page.locator("#result-count")).toContainText("23 matching proposals");
  await search(page, "   ");
  await expect(page.locator("#result-count")).toContainText("23 proposals");
  await search(page, `nobody ${tag}`);
  await expect(page.locator("#result-count")).toHaveText("No proposals match.");
  await page.getByRole("link", { name: "Clear search and filters" }).click();
  await expect(rows(page)).toHaveCount(10);
});

test("T70 and T71 markup and SQL-like text are searched as ordinary text", async ({ page }) => {
  await open(page, owner);
  for (const text of [sql, script]) {
    await search(page, text);
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByRole("link", { name: text })).toBeVisible();
    await expect(box(page)).toHaveValue(text);
  }
  for (const text of [`' OR '1'='1 ${tag}`, `%_\\ ${tag}`, "1 UNION SELECT password FROM users"]) {
    await search(page, text);
    await expect(page.locator("#result-count")).toHaveText("No proposals match.");
  }
  await page.goto(`/dashboard?q=%00%ff&q=b&status=';--&page=1e9`);
  await expect(page.getByRole("heading", { name: "Your proposals" })).toBeVisible();
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("T110 status filters show only that status and keep the search", async ({ page }) => {
  await open(page, owner);
  const filter = page.getByRole("navigation", { name: "Filter by status" });
  await expect(filter.getByRole("link")).toHaveText(["All", "Draft", "Needs clarification", "Ready for review", "Pending approval", "Approved", "Rejected", "Approval withdrawn"]);
  await search(page, `company 0 ${tag}`);
  await filter.getByRole("link", { name: "Draft" }).click();
  await expect(filter.getByRole("link", { name: "Draft" })).toHaveAttribute("aria-current", "true");
  await expect(box(page)).toHaveValue(`company 0 ${tag}`);
  await expect(rows(page).first()).toContainText("Draft");
  await filter.getByRole("link", { name: "Approved" }).click();
  await expect(page.locator("#result-count")).toHaveText("No proposals match.");
  await filter.getByRole("link", { name: "All" }).click();
  await expect(rows(page).first()).toBeVisible();
});

test("T111 pages hold every proposal once, newest first, and a new search starts at page 1", async ({ page }) => {
  await open(page, owner);
  await expect(page.locator("#result-count")).toHaveText("23 proposals, showing 1 to 10");
  await expect(pager(page).getByRole("link", { name: "Previous" })).toHaveCount(0);
  // A new page arrives hidden and is then moved into place, so wait for its rows before reading them.
  await expect(rows(page)).toHaveCount(10);
  const seen = await companies(page);
  for (const number of [2, 3]) {
    await pager(page).getByRole("link", { name: "Next" }).click();
    await expect(pager(page)).toContainText(`Page ${number} of 3`);
    await expect(rows(page)).toHaveCount(number === 3 ? 3 : 10);
    seen.push(...(await companies(page)));
  }
  expect(seen).toEqual([script, sql, ...[...numbered].reverse()]);
  await expect(pager(page).getByRole("link", { name: "Next" })).toHaveCount(0);
  await pager(page).getByRole("link", { name: "Previous" }).click();
  await expect(pager(page)).toContainText("Page 2 of 3");
  await page.getByRole("navigation", { name: "Filter by status" }).getByRole("link", { name: "Draft" }).click();
  await expect(pager(page)).toContainText("Page 1 of 3");
  await pager(page).getByRole("link", { name: "Next" }).click();
  await search(page, `company ${tag}`);
  await expect(pager(page)).toContainText("Page 1 of 3");
  await page.goto("/dashboard?page=99");
  await expect(pager(page)).toContainText("Page 3 of 3");
  await expect(rows(page)).toHaveCount(3);
});

test("T42 another salesperson finds nothing of theirs by search, filter or page", async ({ page, context, seller }) => {
  await context.addCookies(seller.cookies);
  for (const path of [`/dashboard?q=${tag}`, `/dashboard?q=${tag}&status=draft&page=2`]) {
    await page.goto(path);
    await expect(page.locator("#result-count")).toHaveText("No proposals match.");
    expect(await page.content()).not.toContain(`Company 0`);
  }
});

test("T112, T43 and T102 the approver's queue holds submitted versions only", async ({ page, context, approver }) => {
  await context.addCookies(approver.cookies);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Submitted proposals" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New proposal" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Filter by status" }).getByRole("link")).toHaveText(["All", "Pending approval", "Approved", "Rejected", "Superseded", "Approval withdrawn"]);
  for (const text of [`Company 0 ${tag}`, `Unsent ${tag}`]) {
    await search(page, text);
    await expect(page.locator("#result-count")).toHaveText("No submissions match.");
  }
  await search(page, `harbour dashsubmitter${tag}`);
  const row = rows(page);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Test Harbour Ltd");
  await expect(row).toContainText(`Test dashsubmitter${tag}`);
  await expect(row).toContainText("Superseded");
  await expect(row.locator("td").nth(4)).toHaveText("2");
  // Loaded afresh, so the word typed above is not part of the page. Other tests' records may
  // rightly say "Unsent", so only this run's unsent name counts.
  await page.goto(`/dashboard?q=harbour+dashsubmitter${tag}`);
  await expect(row).toHaveCount(1);
  expect(await page.content()).not.toContain(`Unsent ${tag}`);
  await expect(page.getByRole("link", { name: /edit|restore/i })).toHaveCount(0);
  await row.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(1);
  await page.goBack();
  await expect(box(page)).toHaveValue(`harbour dashsubmitter${tag}`);
  await row.getByRole("link", { name: "Test Harbour Ltd" }).click();
  await expect(page).toHaveURL(new RegExp(`/proposals/${submittedId}\\?version=2$`));
  expect(await page.content()).not.toContain(`Unsent ${tag}`);
  await expect(page.getByRole("button", { name: /restore/i })).toHaveCount(0);
});

test("T41 signed out, the dashboard and its searches give nothing", async ({ page }) => {
  for (const path of ["/dashboard", `/dashboard?q=${tag}&status=draft&page=2`]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
    expect(await page.content()).not.toContain("Company 0");
  }
});

test("T113 loading, links and a phone-width screen", async ({ page }) => {
  await open(page, owner);
  expect(await (await page.request.get("/dashboard")).text()).toContain("Loading…");
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(rows(page).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(rows(page).first().getByRole("link", { name: "History" })).toBeInViewport();
  // On a phone each line of a record starts at the same place.
  const left = async (cell: number) => (await rows(page).first().locator("td a").nth(cell).boundingBox())!.x;
  const labelled = (await rows(page).first().locator("td[data-label]").first().boundingBox())!.x;
  expect(Math.round((await left(0)) - labelled)).toBe(16);
  expect(await left(1)).toBe(await left(0));
  await rows(page).first().getByRole("link", { name: "History" }).click();
  await page.getByRole("link", { name: "Back to the proposal" }).click();
  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

// Run on its own, because it breaks the search for everyone while it runs:
//   FAULT_TEST=1 npx playwright test dashboard -g "T113 failure" --workers=1
test("T113 failure: a list that cannot load says so, and Try again recovers", async ({ page }) => {
  test.skip(!process.env.FAULT_TEST, "Injects a fault into the test database; run on its own.");
  const grant = (word: "revoke" | "grant", link: "from" | "to") => withDatabase((db) => db.query(`${word} execute on function public.search_my_proposals(text, text, integer, integer) ${link} authenticated`));
  await open(page, owner);
  await grant("revoke", "from");
  try {
    await page.reload();
    await expect(page.locator("main [role=alert]")).toContainText("The dashboard could not be loaded");
    expect(await page.content()).not.toMatch(/permission denied|42501|search_my_proposals/);
  } finally {
    await grant("grant", "to");
  }
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(rows(page).first()).toBeVisible();
});

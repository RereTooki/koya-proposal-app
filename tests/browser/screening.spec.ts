import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { acceptDetails, admin, intake, saveVersion, sections, submitVersion, terms } from "../integration/helpers";
import { test as base, expect, signIn, type Session } from "./fixtures";

// The check of meaning as a salesperson sees it, against the real app and database, with a pretend Claude server.

const complete = { ...intake, proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "" } };
const test = base.extend<{ owner: Session }>({
  owner: async ({ browser, baseURL, context }, provide) => {
    const user = await signIn(browser, baseURL!, "screenowner", "salesperson");
    await context.addCookies(user.cookies);
    await provide(user);
  },
});
async function draft(user: Session, changes: object) {
  const company = `Meaning ${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: user.id, p_submission_key: randomUUID(), p_intake: { ...complete, company_name: company, ...changes } });
  if (error) throw error;
  return { id: data[0].proposal_id as string, company };
}
const runCount = async (id: string) => (await admin.from("generation_runs").select("id").eq("proposal_id", id)).data!.length;
const asked = async (text: string) => ((await (await fetch("http://127.0.0.1:3101/screenings")).json()) as { notes: Record<string, string> }[]).filter(({ notes }) => JSON.stringify(notes).includes(text)).length;
const panel = (page: Page) => page.getByRole("region", { name: /^Generate the/ });
const button = (page: Page) => page.getByRole("button", { name: "Generate proposal" });

test("the gibberish that used to pass is refused on the page, with no request to Claude", async ({ page, owner }) => {
  const made = await draft(owner, { client_needs_summary: "sasffsa msfns wesfa smhae lgjsda" });
  await page.goto(`/proposals/${made.id}`);
  await expect(panel(page)).toContainText("These details do not appear to describe a clear business requirement. Please explain the client's problem and what they need.");
  await expect(button(page)).toBeDisabled();
  // The server gives the same answer to a request that skips the page.
  const reply = await page.evaluate(async ([id, userId]) => {
    const response = await fetch(`/proposals/${id}/generate`, { method: "POST", body: JSON.stringify({ userId, requestKey: crypto.randomUUID(), expectedVersion: 1, replaceEdited: false, section: null }) });
    return { status: response.status, code: (await response.json()).code };
  }, [made.id, owner.id] as const);
  expect(reply).toEqual({ status: 422, code: "DETAILS_NEEDED" });
  expect([await asked("sasffsa"), await runCount(made.id)]).toEqual([0, 0]);
});

test("details that mean nothing are explained, kept, and can be corrected", async ({ page, owner }) => {
  const words = `Purple invoice runs beneath honest windows ${randomUUID().slice(0, 8)}`;
  const made = await draft(owner, { project_scope: `${words} [[screen:reject]]` });
  await page.goto(`/proposals/${made.id}`);
  await button(page).click();
  await expect(page.locator("main [role=alert]")).toContainText("Nothing was generated");
  await expect(panel(page)).toContainText("These details do not appear to describe clear project work.");
  await expect(panel(page)).toContainText(`Found in this field: “${words}`);
  await expect(panel(page)).toContainText("It would help to add: what is going wrong for the client now; who will use it.");
  await expect(page.locator("main")).not.toContainText(/A note from the stub|haiku-5-5: |stack|JSON/);
  await expect(button(page)).toBeDisabled();
  // A reload asks nothing and shows the same.
  await page.reload();
  await expect(panel(page)).toContainText("do not appear to describe clear project work");
  expect([await asked(words), await runCount(made.id)]).toEqual([1, 0]);

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel(/^Project scope/)).toHaveValue(`${words} [[screen:reject]]`);
  await page.getByLabel(/^Project scope/).fill("A portal where warehouse staff track each order.");
  await page.getByRole("button", { name: "Save new version" }).click();
  await expect(page.getByText("Version 2 saved. Earlier")).toBeVisible();
  await button(page).click();
  await expect(page.getByText("The text was generated and saved as version 3.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("region", { name: "History" })).toContainText("Call details checked: no clear business requirement was found");
});

test("when the check is unavailable nothing is generated and it can be tried again", async ({ page, owner }) => {
  const made = await draft(owner, { project_scope: "An order tracking portal for the depot. [[screen:overloaded]]" });
  await page.goto(`/proposals/${made.id}`);
  await button(page).click();
  await expect(page.locator("main [role=alert]")).toContainText("The checking service is busy, so the details could not be checked. Nothing was generated or submitted, and your details are saved.");
  await expect(page.locator("main")).not.toContainText("PRIVATE");
  await expect(button(page)).toBeEnabled();
  expect(await runCount(made.id)).toBe(0);
});

test("a proposal written by hand is checked when it is submitted", async ({ page, owner }) => {
  const made = await draft(owner, { project_scope: "A portal for the depot team. [[screen:clarify]]" });
  const saved = await saveVersion(owner.id, made.id, 1, { p_intake: { ...complete, company_name: made.company, project_scope: "A portal for the depot team. [[screen:clarify]]" }, p_sections: sections, p_terms: terms });
  expect(saved.error).toBeNull();
  await page.goto(`/proposals/${made.id}`);
  const submit = page.getByRole("region", { name: "Submit for approval" });
  for (const box of await submit.getByRole("checkbox").all()) await box.check();
  await submit.getByRole("button", { name: "Submit for approval" }).click();
  await page.getByRole("button", { name: "Confirm submission" }).click();
  await expect(page.locator("main [role=alert]")).toContainText("Nothing was submitted. Project scope: The project scope is understandable, but more detail is needed before a proposal can be prepared.");
  expect((await admin.from("approval_requests").select("id").eq("proposal_id", made.id)).data).toEqual([]);
  await page.reload();
  await expect(page.getByRole("region", { name: "Details to correct before submission" })).toBeVisible();
  await expect(submit).toHaveCount(0);
});

test("a very short time for a large scope is explained, and the approver sees the warning and the explanation", async ({ page, owner, approver, browser, baseURL }) => {
  const scope = "A customer portal and a mobile app, Paystack integration, data migration, user roles, user acceptance testing and staff training.";
  const made = await draft(owner, { project_scope: scope, proposed_timeline: "2 weeks" });
  await acceptDetails(made.id);
  await page.goto(`/proposals/${made.id}`);
  await button(page).click();
  await expect(page.getByText("The text was generated and saved as version 2.")).toBeVisible({ timeout: 20_000 });
  const open = page.getByRole("list", { name: "Checks to settle" });
  await expect(open).toContainText("Proposed timeline: does not seem to fit the scope");
  await expect(open).toContainText("This delivery period appears unusually short for the requested work");
  await open.getByRole("button", { name: /^Explain this/ }).click();
  await open.getByRole("textbox").fill("Three teams work at the same time, as agreed with Amara.");
  await open.getByRole("button", { name: "Save explanation" }).click();
  await expect(page.getByRole("list", { name: "Settled checks" })).toContainText("Three teams work at the same time");

  const latest = (await admin.from("proposal_versions").select("id, version_number, intake, sections, commercial_terms, flags, sources").eq("proposal_id", made.id).order("version_number", { ascending: false }).limit(1).single()).data!;
  expect(latest.intake.proposed_timeline).toBe("2 weeks");
  const confirmed = await saveVersion(owner.id, made.id, latest.version_number, { p_intake: latest.intake, p_sections: latest.sections, p_flags: latest.flags, p_sources: latest.sources, p_terms: latest.commercial_terms.map((term: object) => ({ ...term, status: "confirmed" })) });
  expect((await submitVersion(owner, made.id, confirmed.data![0].version_id)).error).toBeNull();
  const context = await browser.newContext({ baseURL });
  await context.addCookies(approver.cookies);
  const view = await context.newPage();
  await view.goto(`/proposals/${made.id}`);
  await expect(view.getByRole("list", { name: "Settled checks" })).toContainText("unusually short for the requested work");
  await expect(view.getByRole("list", { name: "Settled checks" })).toContainText("Three teams work at the same time");
  await context.close();
});

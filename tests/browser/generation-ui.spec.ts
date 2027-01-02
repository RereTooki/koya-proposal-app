import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { acceptDetails, admin, intake, saveVersion, withDatabase, submitVersion } from "../integration/helpers";
import { test as base, expect, signIn, type Session } from "./fixtures";

// The generation screen, against the real app and database, with a pretend Claude server.

const complete = {
  ...intake, proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "INTERNAL-NOTE only" },
};
const sectionTitles = ["Introduction", "Proposed Solution", "Deliverables", "Timeline", "Pricing", "Next Steps"];

async function draft(user: Session, behaviour = "good", changes: object = {}) {
  const company = `Screen ${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc("create_proposal", {
    p_actor_id: user.id, p_submission_key: randomUUID(),
    p_intake: { ...complete, company_name: company, client_needs_summary: `Orders are missed because staff copy them by hand. [[stub:${behaviour}]]`, ...changes },
  });
  if (error) throw error;
  return { id: data[0].proposal_id as string, company };
}
const callsFor = async (company: string) =>
  ((await (await fetch("http://127.0.0.1:3101/calls")).json()) as { company: string }[]).filter((call) => call.company === company).length;
const versionCount = async (id: string) => (await admin.from("proposal_versions").select("id").eq("proposal_id", id)).data!.length;
const runCount = async (id: string) => (await admin.from("generation_runs").select("id").eq("proposal_id", id)).data!.length;

const generateButton = (page: Page) => page.getByRole("button", { name: "Generate proposal" });
const alert = (page: Page) => page.locator("main [role=alert]");
const progress = (page: Page) => page.getByRole("status").filter({ hasText: /Generation in progress|Checking the details/ });
const done = (page: Page, version = 2) => page.getByText(`The text was generated and saved as version ${version}.`);
const textOf = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Each test has its own salesperson, because ten generations an hour is a real limit here too. */
const test = base.extend<{ owner: Session }>({
  owner: async ({ browser, baseURL, context }, provide) => {
    const user = await signIn(browser as Browser, baseURL!, "screenowner", "salesperson");
    await context.addCookies(user.cookies);
    await provide(user);
  },
});

test("T01 (simulated) generates from complete details and shows all six sections", async ({ page, owner }) => {
  const made = await draft(owner, "slow");
  await page.goto(`/proposals/${made.id}`);
  await expect(page.getByText("Ready to generate.")).toBeVisible();
  await expect(page.getByText("Proposal text", { exact: true })).toHaveCount(0);
  await generateButton(page).click();
  await expect(progress(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Generating…" })).toBeDisabled();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });

  for (const title of sectionTitles) await expect(textOf(page, title).getByRole("heading", { level: 3 })).toHaveText(title);
  await expect(textOf(page, "Proposed Solution").getByRole("heading", { level: 4 })).toHaveText(["Project scope", "Recommended approach"]);
  await expect(textOf(page, "Deliverables").getByRole("listitem")).toHaveText(["An order tracking portal", "A user guide"]);
  await expect(textOf(page, "Timeline").locator("p").first()).toHaveText("Proposed timeline: 8 weeks");
  await expect(textOf(page, "Pricing").locator("p").first()).toHaveText("Proposed price: ₦5,000,000 (NGN)");
  await expect(textOf(page, "Proposal text")).toHaveCount(1);
  expect(await textOf(page, "Proposal text").innerText()).not.toContain("INTERNAL-NOTE");
  await expect(page.getByRole("button", { name: "Generate again" })).toBeEnabled();
  await page.screenshot({ path: "docs/screenshots/generate-result.png", fullPage: true });

  // The owner sees what the run used.
  await page.getByText("Generation usage").click();
  await expect(page.getByText(/Input tokens: [\d,]+\. Output tokens: [\d,]+\. Estimated cost: \$\d+\.\d{4}\./)).toBeVisible();
  // Returning later shows the same result and starts nothing.
  await page.reload();
  await expect(done(page)).toBeVisible();
  expect([await versionCount(made.id), await runCount(made.id), await callsFor(made.company)]).toEqual([2, 1, 1]);
});

test("T02 (simulated) keeps an unknown price and timeline unknown", async ({ page, owner }) => {
  const made = await draft(owner, "good", { proposed_timeline: "", client_email: "", estimated_pricing: { type: null, currency: null, min_minor: null, max_minor: null, note: "" } });
  await page.goto(`/proposals/${made.id}`);
  const gaps = page.getByRole("region", { name: "Needed before submission" });
  for (const name of ["Client email", "Proposed timeline", "Price"]) await expect(gaps.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  await expect(textOf(page, "Timeline").locator("p").first()).toHaveText("To be confirmed.");
  await expect(textOf(page, "Pricing").locator("p").first()).toHaveText("To be confirmed.");
  await expect(gaps.getByRole("listitem").filter({ hasText: "Price" })).toBeVisible();
  const { data } = await admin.from("proposal_versions").select("id, commercial_terms").eq("proposal_id", made.id).eq("version_number", 2).single();
  expect(data!.commercial_terms).toEqual([]);
  const submitted = await submitVersion(owner, made.id, data!.id, []);
  expect(submitted.error?.message).toBe("NOT_READY");
});

test("the button stays unavailable until the four required details are recorded", async ({ page, owner }) => {
  const made = await draft(owner, "good", { client_needs_summary: "", project_scope: "" });
  await page.goto(`/proposals/${made.id}`);
  await expect(generateButton(page)).toBeDisabled();
  const panel = page.getByRole("region", { name: "Generate the proposal text" });
  await expect(panel.getByRole("listitem")).toHaveText([/^Summary of the client's needs: Please provide more detail/, /^Project scope: The project scope is too short/]);
  await expect(page.getByText("Ready to generate.")).toHaveCount(0);
  await page.screenshot({ path: "docs/screenshots/generate-missing.png" });
});

for (const [test_, behaviour, words] of [
  ["T20", "invalid_key", "refused the application's key"], ["T21", "rate_limited", "too many requests"], ["T21", "overloaded", "busy"],
  ["T23", "not_json", "did not have the expected sections"], ["T23", "missing_part", "did not have the expected sections"], ["T23", "ended_midway", "could not reach Claude"],
  ["T24", "refused", "declined to write"], ["T24", "cut_off", "cut off"], ["T24", "schema_failed", "did not have the expected sections"], ["T24", "paused", "ended early"],
] as const) {
  test(`${test_} ${behaviour}: a clear message, and nothing changes`, async ({ page, owner }) => {
    const made = await draft(owner, behaviour);
    await page.goto(`/proposals/${made.id}`);
    await generateButton(page).click();
    await expect(alert(page)).toContainText(words, { timeout: 20_000 });
    await expect(alert(page)).toContainText("Your earlier version is unchanged.");
    await expect(alert(page)).not.toContainText(/PRIVATE|made-up-key|req_|_error/);
    await expect(generateButton(page)).toBeEnabled();
    // The message is still there after returning.
    await page.reload();
    await expect(alert(page)).toContainText(words);
    await expect(page.getByText("Proposal text", { exact: true })).toHaveCount(0);
    expect([await versionCount(made.id), await runCount(made.id)]).toEqual([1, 1]);
  });
}

test("T20 wrong Claude settings: a clear message, and nothing is started", async ({ page, owner }) => {
  const made = await draft(owner);
  await page.goto(`http://localhost:3102/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(alert(page)).toContainText("Text generation is not set up yet. Contact the administrator.");
  await expect(alert(page)).not.toContainText(/ANTHROPIC|not-a-priced-model/);
  expect([await versionCount(made.id), await runCount(made.id), await callsFor(made.company)]).toEqual([1, 0, 0]);
});

test("T28 repeated clicks and a second tab make one run and one call", async ({ page, context, owner }) => {
  test.slow();
  const made = await draft(owner, "slowest");
  const second = await context.newPage();
  await page.goto(`/proposals/${made.id}`);
  await second.goto(`/proposals/${made.id}`);
  await generateButton(page).dblclick();
  await generateButton(page).click({ force: true, timeout: 1000 }).catch(() => undefined);
  await expect.poll(() => callsFor(made.company)).toBe(1);

  await generateButton(second).click();
  await expect(alert(second)).toContainText("already being generated");
  await second.reload();
  await expect(progress(second)).toContainText("Generation in progress");
  await expect(done(page)).toBeVisible({ timeout: 45_000 });
  await expect(done(second)).toBeVisible({ timeout: 45_000 });
  expect([await versionCount(made.id), await runCount(made.id), await callsFor(made.company)]).toEqual([2, 1, 1]);
});

test("T29 reloading or leaving during generation loses nothing and starts nothing", async ({ page, owner }) => {
  const made = await draft(owner, "slower");
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(progress(page)).toContainText("Generation in progress");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: "docs/screenshots/generate-progress-phone.png" });
  expect(await fitsWidth(page)).toBe(true);
  await page.goto("/dashboard");
  await page.goto(`/proposals/${made.id}`);
  await expect(progress(page)).toContainText("Generation in progress");
  await expect(page.getByRole("button", { name: "Generating…" })).toBeDisabled();
  await expect(done(page)).toBeVisible({ timeout: 45_000 });
  await expect(textOf(page, "Introduction")).toContainText("Thank you for talking with us.");
  expect([await versionCount(made.id), await runCount(made.id), await callsFor(made.company)]).toEqual([2, 1, 1]);
});

test("T29 an interrupted run is shown as interrupted, and generating again works", async ({ page, owner }) => {
  const made = await draft(owner);
  await acceptDetails(made.id);
  const started = await admin.rpc("start_generation", { p_actor_id: owner.id, p_proposal_id: made.id, p_request_key: randomUUID(), p_expected_version: 1, p_model: "claude-sonnet-5-6", p_reserve_micros: 1000 });
  expect(started.error).toBeNull();
  await page.goto(`/proposals/${made.id}`);
  await expect(progress(page)).toContainText("Generation in progress");
  await withDatabase((db) => db.query("update public.generation_runs set expires_at = now() - interval '1 second' where proposal_id = $1", [made.id]));
  // The open page notices without being reloaded.
  await expect(alert(page)).toContainText("Text generation was interrupted, so nothing was changed.");
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
});

test("T122 an edit made during generation wins, and the screen says so", async ({ page, owner }) => {
  const made = await draft(owner, "slower");
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect.poll(() => callsFor(made.company)).toBe(1);
  const edit = await saveVersion(owner.id, made.id, 1, { p_change_kind: "intake", p_intake: { ...complete, company_name: made.company }, p_sections: {}, p_terms: [] });
  expect(edit.error).toBeNull();
  await expect(alert(page)).toContainText("Your edit was kept.", { timeout: 45_000 });
  await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
  expect(await versionCount(made.id)).toBe(2);
});

test("T72 past the hourly limit: refused with a reason, and Claude is not called", async ({ page, owner }) => {
  const made = await draft(owner);
  await acceptDetails(made.id);
  await withDatabase((db) => db.query(`insert into public.generation_runs (proposal_id, requested_by, request_key, base_version, model, reserved_micros, status, expires_at, finished_at, attempts, measured_attempts, cost_micros, error_code)
    select $1, $2, gen_random_uuid(), 1, 'claude-sonnet-5-6', 1, 'failed', now(), now(), 1, 1, 0, 'refused' from generate_series(1, 10)`, [made.id, owner.id]));
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(alert(page)).toContainText("limit of 10 generations in an hour");
  expect([await versionCount(made.id), await callsFor(made.company)]).toEqual([1, 0]);
});

test("a lost reply is recovered without generating twice", async ({ page, owner }) => {
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  // The server does the work, and the reply never reaches the page.
  await page.route("**/generate", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 45_000 });
  expect([await versionCount(made.id), await runCount(made.id), await callsFor(made.company)]).toEqual([2, 1, 1]);
});

test("a request that never arrives can be repeated with the same key", async ({ page, owner }) => {
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  const keys: string[] = [];
  let online = false;
  await page.route("**/generate", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().postDataJSON().requestKey);
    return online ? route.continue() : route.abort();
  });
  await generateButton(page).click();
  await expect(alert(page)).toContainText("Nothing appears to have started.", { timeout: 45_000 });
  online = true;
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(await runCount(made.id)).toBe(1);
});

test("a stale page, an ended session and an unavailable service each explain themselves", async ({ page, context, owner }) => {
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  // The reply the server gives when its database cannot be reached, supplied here because a real outage would stop every other test.
  await page.route("**/generate", (route) => route.fulfill({ status: 503, json: { ok: false, code: "unavailable", message: "The service is unavailable, so nothing was started. Try again shortly." } }), { times: 1 });
  await generateButton(page).click();
  await expect(alert(page)).toContainText("The service is unavailable, so nothing was started.");

  const edit = await saveVersion(owner.id, made.id, 1, { p_change_kind: "intake", p_intake: { ...complete, company_name: made.company }, p_sections: {}, p_terms: [] });
  expect(edit.error).toBeNull();
  await generateButton(page).click();
  await expect(alert(page)).toContainText("A newer version of this proposal was saved");
  await alert(page).getByRole("button", { name: "Reload the page" }).click();
  await expect(page.getByText("Version 2", { exact: true })).toBeVisible();

  await context.clearCookies();
  await generateButton(page).click();
  await expect(alert(page)).toContainText("Your session has ended.");
  await expect(alert(page).getByRole("link", { name: "Sign in using a new tab" })).toBeVisible();
  expect([await runCount(made.id), await callsFor(made.company)]).toEqual([0, 0]);
});

test("generating again asks first, and asks again before replacing words a person wrote", async ({ page, owner }) => {
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  const again = page.getByRole("button", { name: "Generate again" });
  const confirm = page.getByRole("group", { name: "Confirm generation" });
  await again.click();
  await expect(confirm).toContainText("Version 2 is kept and can be restored.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(await callsFor(made.company)).toBe(1);

  const { data } = await admin.from("proposal_versions").select("intake, sections, commercial_terms").eq("proposal_id", made.id).eq("version_number", 2).single();
  const edit = await saveVersion(owner.id, made.id, 2, { p_intake: data!.intake, p_sections: { ...data!.sections, introduction: "My own words." }, p_terms: data!.commercial_terms });
  expect(edit.error).toBeNull();
  await page.reload();
  await again.click();
  await confirm.getByRole("button", { name: "Yes, generate again" }).click();
  await expect(confirm).toContainText("Replace the text that was edited by hand?");
  expect([await versionCount(made.id), await callsFor(made.company)]).toEqual([3, 1]);
  await confirm.getByRole("button", { name: "Yes, replace the text" }).click();
  await expect(done(page, 4)).toBeVisible({ timeout: 20_000 });
  await page.goto(`/proposals/${made.id}/versions/3`);
  await expect(textOf(page, "Introduction")).toContainText("My own words.");
});

test("editing the call details updates Timeline and Pricing and warns about the rest", async ({ page, owner }) => {
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Amount").fill("6,500,000");
  await page.getByLabel("Proposed timeline").fill("10 weeks");
  await page.getByRole("button", { name: "Save new version" }).click();
  await expect(textOf(page, "Pricing").locator("p").first()).toHaveText("Proposed price: ₦6,500,000 (NGN)");
  await expect(textOf(page, "Timeline").locator("p").first()).toHaveText("Proposed timeline: 10 weeks");
  await expect(textOf(page, "Introduction")).toContainText("Thank you for talking with us.");
  await expect(page.getByText("The call details were edited after this text was written.")).toBeVisible();
  await expect(done(page, 3)).toHaveCount(0);
});

test("generated text is only ever shown as text", async ({ page, owner }) => {
  const made = await draft(owner, "markup");
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  await expect(textOf(page, "Introduction")).toContainText("<script>window.hacked=1</script>");
  await expect(page.locator("main img, main script, main a[href^='javascript']")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
});

test("flagged statements are listed with their section, on desktop and phone", async ({ page, owner }) => {
  const made = await draft(owner, "invents");
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  const flags = page.getByRole("group", { name: "Statements to check" });
  await expect(flags).toContainText("Next Steps: “guarantee” — not found in the recorded details");
  await expect(flags).toContainText("₦2,000,000");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fitsWidth(page)).toBe(true);
  await page.screenshot({ path: "docs/screenshots/generate-result-phone.png", fullPage: true });
});

test("approvers cannot generate, and see the text of what was submitted", async ({ page, context, owner, approver }) => {
  const made = await draft(owner);
  await saveVersion(owner.id, made.id, 1, { p_intake: { ...complete, company_name: made.company } });
  const version = await owner.client.from("proposal_versions").select("id").eq("proposal_id", made.id).eq("version_number", 2).single();
  const submitted = await submitVersion(owner, made.id, version.data!.id, ["price", "timeline"]);
  expect(submitted.error).toBeNull();
  await context.clearCookies();
  await context.addCookies(approver.cookies);
  await page.goto(`/proposals/${made.id}`);
  await expect(textOf(page, "Deliverables")).toBeVisible();
  await expect(page.getByRole("button", { name: /Generate/ })).toHaveCount(0);
});

// The real time limit, which takes four minutes. Run on its own:
//   LONG_TEST=1 npx playwright test generation-ui -g "T22"
test("T22 Claude never answers: stopped at the real 240-second limit, and nothing changes", async ({ page, owner }) => {
  test.skip(!process.env.LONG_TEST, "Waits out the real time limit; run on its own.");
  test.setTimeout(330_000);
  const made = await draft(owner, "silent");
  await page.goto(`/proposals/${made.id}`);
  const started = Date.now();
  await generateButton(page).click();
  await expect(alert(page)).toContainText("Claude took too long", { timeout: 290_000 });
  const seconds = (Date.now() - started) / 1000;
  console.log(`T22 stopped after ${seconds.toFixed(1)} seconds`);
  expect(seconds).toBeGreaterThan(235);
  expect(seconds).toBeLessThan(270);
  await expect(alert(page)).toContainText("Your earlier version is unchanged.");
  const { data } = await admin.from("generation_runs").select("status, error_code, attempts, cost_micros").eq("proposal_id", made.id);
  expect(data).toEqual([{ status: "failed", error_code: "timed_out", attempts: 1, cost_micros: null }]);
  expect([await versionCount(made.id), await callsFor(made.company)]).toEqual([1, 1]);
});

test("weak details: saved as a draft, explained on the page, and refused by the server without a run or a call", async ({ page, owner }) => {
  const made = await draft(owner, "good", { client_needs_summary: "website", project_scope: "asdfghjkl qwerty", recommended_services: "!!!!" });
  await page.goto(`/proposals/${made.id}`);
  await expect(generateButton(page)).toBeDisabled();
  await expect(page.getByRole("region", { name: "Generate the proposal text" }).getByRole("listitem")).toHaveText([
    /^Summary of the client's needs: Please provide more detail/, /^Project scope: This text appears repetitive/, /^Recommended services: This text appears repetitive/,
  ]);
  expect(await fitsWidth(page)).toBe(true);
  // The button is only a convenience. The same request sent straight to the address is refused too.
  for (const section of [null, "introduction"]) {
    const reply = await page.request.post(`/proposals/${made.id}/generate`, { headers: { origin: "http://localhost:3100" }, data: { userId: owner.id, requestKey: randomUUID(), expectedVersion: 1, section } });
    expect([reply.status(), (await reply.json()).code]).toEqual([422, "DETAILS_NEEDED"]);
  }
  expect([await runCount(made.id), await versionCount(made.id), await callsFor(made.company)]).toEqual([0, 1, 0]);

  await page.goto(`/proposals/${made.id}/edit`);
  for (const name of ["client_needs_summary", "project_scope"]) await expect(page.locator(`#${name}-hint`).locator("..")).toContainText("Needed before generating");
  await page.locator("#client_needs_summary").fill("Clinic loses bookings because phones are busy.");
  await page.locator("#project_scope").fill("Booking website and reception dashboard.");
  await page.locator("#recommended_services").fill("");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Ready to generate.")).toBeVisible();
  await generateButton(page).click();
  await expect(done(page, 3)).toBeVisible({ timeout: 20_000 });
  expect([await runCount(made.id), await callsFor(made.company)]).toEqual([1, 1]);
});

test("weak details under existing text: no section can be regenerated", async ({ page, owner }) => {
  const made = await draft(owner);
  await page.goto(`/proposals/${made.id}`);
  await generateButton(page).click();
  await expect(done(page)).toBeVisible({ timeout: 20_000 });
  const { data } = await admin.from("proposal_versions").select("intake, sections, commercial_terms").eq("proposal_id", made.id).eq("version_number", 2).single();
  const saved = await saveVersion(owner.id, made.id, 2, { p_intake: { ...data!.intake, project_scope: "website" }, p_sections: data!.sections, p_terms: data!.commercial_terms });
  expect(saved.error).toBeNull();
  await page.reload();
  await expect(page.getByRole("button", { name: "Regenerate Deliverables" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Edit Deliverables" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Generate again" })).toBeDisabled();
  const reply = await page.request.post(`/proposals/${made.id}/generate`, { headers: { origin: "http://localhost:3100" }, data: { userId: owner.id, requestKey: randomUUID(), expectedVersion: 3, section: "deliverables", replaceEdited: true } });
  expect(reply.status()).toBe(422);
  expect([await runCount(made.id), await versionCount(made.id), await callsFor(made.company)]).toEqual([1, 3, 1]);
});

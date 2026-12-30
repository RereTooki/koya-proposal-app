import { randomUUID } from "node:crypto";
import type { Page, Request } from "@playwright/test";
import { test, expect, savedProposals } from "./fixtures";

const newCompany = () => `Test Harbour ${randomUUID().slice(0, 8)}`;
const save = (page: Page) => page.getByRole("button", { name: "Save draft" });
const summary = (page: Page) => page.locator("form [role=alert]");
const isAction = (request: Request) => request.method() === "POST" && "next-action" in request.headers();

async function fillNames(page: Page, company: string) {
  await page.getByLabel("Client name").fill("Amara Cole");
  await page.getByLabel("Company name").fill(company);
}
async function expectSaved(page: Page, company: string) {
  await page.waitForURL("**/dashboard?created=*");
  await expect(page.getByRole("status")).toContainText(`Draft saved for ${company}`);
}
/** Saves once, and returns the request the form sent so it can be altered and sent again. */
async function captureSave(page: Page, company: string) {
  await fillNames(page, company);
  const [request] = await Promise.all([page.waitForRequest(isAction), save(page).click()]);
  await expectSaved(page, company);
  const headers = await request.allHeaders();
  const [body] = JSON.parse(request.postData()!) as [{ userId: string; submissionKey: string; values: Record<string, unknown> }];
  const send = (data: string, changes: Record<string, string> = {}) => page.request.post("/proposals/new", {
    data, maxRedirects: 0,
    headers: { "next-action": headers["next-action"]!, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: new URL(page.url()).origin, ...changes },
  });
  const repeat = (values: Record<string, unknown>) => send(JSON.stringify([{ ...body, submissionKey: randomUUID(), values: { ...body.values, ...values } }]));
  return { body, send, repeat };
}

test("T10 empty form: each required field is explained and nothing is sent", async ({ form }) => {
  let sent = 0;
  form.on("request", (request) => { if (isAction(request)) sent++; });
  await save(form).click();
  await expect(summary(form)).toBeFocused();
  await expect(form.locator("#client_name-error")).toHaveText("Client name is required.");
  await expect(form.locator("#company_name-error")).toHaveText("Company name is required.");
  await expect(summary(form).getByRole("listitem")).toHaveCount(2);
  await form.getByLabel("Client name").fill("Amara");
  await expect(form.locator("#client_name-error")).toHaveCount(0);
  expect(sent).toBe(0);
});

test("T11 whitespace-only names are treated as empty", async ({ form }) => {
  await form.getByLabel("Client name").fill("   ");
  await form.getByLabel("Company name").fill("\u00A0\u200B");
  await save(form).click();
  await expect(summary(form).getByRole("listitem")).toHaveCount(2);
});

test("T12 invalid email is refused by the browser and, when that is bypassed, by the server", async ({ form, seller }) => {
  await fillNames(form, newCompany());
  await form.getByLabel("Client email").fill("amara@");
  await save(form).click();
  await expect(form.locator("#client_email-error")).toContainText("valid email address");
  await form.getByLabel("Client email").fill("");

  const { repeat } = await captureSave(form, newCompany());
  const bypassed = newCompany();
  const response = await repeat({ company_name: bypassed, client_email: "amara@" });
  expect(await response.text()).toContain("Enter one valid email address");
  expect(await savedProposals(seller, bypassed)).toEqual([]);
});

test("T13 a price without a currency is saved as a draft and cannot be submitted", async ({ form, seller }) => {
  const company = newCompany();
  await fillNames(form, company);
  await form.getByLabel("Fixed price").check();
  await form.getByLabel("Amount").fill("5,000");
  await save(form).click();
  await expectSaved(form, company);
  await expect(form.getByRole("status")).toContainText("not been submitted");
  await expect(form.getByRole("status")).toContainText(/Still needed before submission: .*Proposed timeline, Price\./);

  const [proposal] = await savedProposals(seller, company);
  expect(proposal).toMatchObject({ status: "draft", current_version: 1 });
  expect(proposal!.proposal_versions[0]!.intake).toMatchObject({ proposed_timeline: "", estimated_pricing: { type: "fixed", currency: null, min_minor: 500000 } });
  const submitted = await seller.client.rpc("submit_for_approval", {
    p_proposal_id: proposal!.id, p_version_id: proposal!.proposal_versions[0]!.id, p_confirmed_term_ids: [],
  });
  expect(submitted.error?.message).toBe("NOT_READY");
  expect(submitted.error?.details).toContain("NO_CONFIRMED_PRICE");
});

test("T14 a complete form with a price range is stored exactly; a reversed range is refused", async ({ form, seller }) => {
  const company = newCompany();
  await fillNames(form, company);
  await form.getByLabel("Client email").fill("amara@example.com");
  await form.getByLabel("Date of call").fill("2026-12-20");
  await form.getByLabel("Summary of the client's needs").fill("Orders are tracked by hand.");
  await form.getByLabel("Project scope").fill("Line one\n\nLine two");
  await form.getByLabel("Goals and objectives").fill("Fewer missed orders.");
  await form.getByLabel("Recommended services").fill("Design and build.");
  await form.getByLabel("Proposed timeline").fill("8 weeks");
  await form.getByLabel("Price range").check();
  await form.getByLabel("Currency").selectOption("NGN");
  await form.getByLabel("Lowest price").fill("5,000,000.05");
  await form.getByLabel("Highest price").fill("4000000");
  await save(form).click();
  await expect(form.locator("#price_max-result")).toContainText("must not be lower");
  await form.getByLabel("Highest price").fill("7500000");
  await expect(form.locator("#price_min-result")).toHaveText("Will be saved as ₦5,000,000.05");
  await save(form).click();
  await expectSaved(form, company);
  await expect(form.getByRole("status")).not.toContainText("Still needed");

  const [proposal] = await savedProposals(seller, company);
  expect(proposal!.proposal_versions[0]!.intake).toEqual({
    client_name: "Amara Cole", company_name: company, client_email: "amara@example.com", date_of_call: "2026-12-20",
    client_needs_summary: "Orders are tracked by hand.", project_scope: "Line one\n\nLine two", goals_and_objectives: "Fewer missed orders.",
    recommended_services: "Design and build.", proposed_timeline: "8 weeks", salesperson_name: "Test browserseller",
    estimated_pricing: { type: "range", currency: "NGN", min_minor: 500000005, max_minor: 750000000, note: "" },
  });
  const audit = await seller.client.from("audit_events").select("action").eq("proposal_id", proposal!.id);
  expect(audit.data).toEqual([{ action: "proposal.created" }]);
});

test("T14 an amount hidden by changing to 'Not known yet' is not saved", async ({ form, seller }) => {
  const company = newCompany();
  await fillNames(form, company);
  await form.getByLabel("Fixed price").check();
  await form.getByLabel("Amount").fill("5000");
  await form.getByRole("radio", { name: "Not known yet" }).check();
  await save(form).click();
  await expectSaved(form, company);
  const [proposal] = await savedProposals(seller, company);
  expect(proposal!.proposal_versions[0]!.intake.estimated_pricing).toEqual({ type: null, currency: null, min_minor: null, max_minor: null, note: "" });
});

test("T15 text at the limit is saved; one more character is refused with the count", async ({ form, seller }) => {
  const company = newCompany();
  await fillNames(form, company);
  const atLimit = ("x".repeat(99) + "\n").repeat(49) + "x".repeat(100);
  await form.getByLabel("Project scope").fill(atLimit + "x");
  await expect(form.getByTestId("project_scope-count")).toHaveText("5,001 / 5,000");
  await save(form).click();
  await expect(form.locator("#project_scope-error")).toContainText("It has 5,001");
  await form.getByLabel("Project scope").fill(atLimit);
  await expect(form.getByTestId("project_scope-count")).toHaveText("5,000 / 5,000");
  await save(form).click();
  await expectSaved(form, company);
  expect((await savedProposals(seller, company))[0]!.proposal_versions[0]!.intake.project_scope).toBe(atLimit);
});

test("T16 a double click saves one proposal, and the button is locked while saving", async ({ form, seller }) => {
  const company = newCompany();
  let sent = 0;
  await form.route("**/proposals/new", async (route) => {
    if (isAction(route.request())) { sent++; await new Promise((resolve) => setTimeout(resolve, 1000)); }
    await route.continue();
  });
  await fillNames(form, company);
  await save(form).dblclick();
  await expect(form.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await expectSaved(form, company);
  expect(sent).toBe(1);
  expect(await savedProposals(seller, company)).toHaveLength(1);
});

test("T16 a lost reply keeps the text, and saving again finds the first proposal", async ({ form, seller }) => {
  const company = newCompany();
  let drop = true;
  await form.route("**/proposals/new", async (route) => {
    if (!isAction(route.request()) || !drop) return route.continue();
    drop = false;
    await route.fetch(); // The server saves it, but the browser never hears back.
    await route.abort("connectionreset");
  });
  await fillNames(form, company);
  await save(form).click();
  await expect(summary(form)).toContainText("could not confirm");
  await expect(form.getByLabel("Company name")).toHaveValue(company);
  expect(await savedProposals(seller, company)).toHaveLength(1);
  await save(form).click();
  await expectSaved(form, company);
  expect(await savedProposals(seller, company)).toHaveLength(1);
});

test("T16 changing the text after a lost reply is explained, not silently dropped", async ({ form, seller }) => {
  const company = newCompany();
  let drop = true;
  await form.route("**/proposals/new", async (route) => {
    if (!isAction(route.request()) || !drop) return route.continue();
    drop = false;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await fillNames(form, company);
  await save(form).click();
  await expect(summary(form)).toContainText("could not confirm");
  await form.getByLabel("Project scope").fill("Added later");
  await save(form).click();
  await expect(summary(form)).toContainText("already saved");
  await expect(form.getByLabel("Project scope")).toHaveValue("Added later");
  expect(await savedProposals(seller, company)).toHaveLength(1);
});

test("T70 script tags are stored and shown as text", async ({ form, seller }) => {
  const id = randomUUID().slice(0, 8);
  const company = `<img src=x onerror="window.hacked=1"> ${id}`;
  const script = `<script>window.hacked=1</script>`;
  await fillNames(form, company);
  await form.getByLabel("Client name").fill(script);
  await form.getByLabel("Project scope").fill(script);
  await save(form).click();
  await expectSaved(form, company);
  await expect(form.getByRole("cell", { name: company })).toBeVisible();
  await expect(form.getByRole("cell", { name: script }).first()).toBeVisible();
  expect(await form.evaluate(() => "hacked" in window)).toBe(false);
  expect(await form.locator("main img, main script").count()).toBe(0);
  expect((await savedProposals(seller, company))[0]!.proposal_versions[0]!.intake.project_scope).toBe(script);
});

test("T71 SQL text is stored as text, and malformed requests save nothing", async ({ form, seller }) => {
  const sql = `x'); drop table public.proposals; -- ${randomUUID().slice(0, 8)}`;
  const { body, send, repeat } = await captureSave(form, sql);
  expect(await savedProposals(seller, sql)).toHaveLength(1);

  const count = async () => (await seller.client.from("proposals").select("id", { count: "exact", head: true })).count;
  const before = await count();
  const key = randomUUID();
  const bad = ["", "not json", "[]", "[null]", "[5]", "[[]]", "{}", JSON.stringify([{ ...body, submissionKey: "x" }]),
    JSON.stringify([{ ...body, submissionKey: key, values: undefined }]), JSON.stringify([{ ...body, submissionKey: key, values: null }]), JSON.stringify([{ ...body, submissionKey: key, values: "text" }])];
  for (const response of await Promise.all(bad.map((data) => send(data)))) expect(await response.text()).not.toContain('"ok":true');
  for (const values of [{ client_name: { a: 1 } }, { client_name: ["x"] }, { project_scope: "a\0b" }, { currency: "JPY", price_type: "fixed" }, { date_of_call: "2026-02-30" }, { project_scope: "x".repeat(5001) }]) {
    expect(await (await repeat(values)).text()).toContain('"ok":false');
  }
  expect(await count()).toBe(before);
});

test("T48 the server ignores a forged salesperson, owner or status", async ({ form, seller }) => {
  const { repeat } = await captureSave(form, newCompany());
  const company = newCompany();
  expect(await (await repeat({ company_name: company, salesperson_name: "Forged", owner_id: randomUUID(), status: "approved" })).text()).toContain('"ok":true');
  const [proposal] = await savedProposals(seller, company);
  expect(proposal!.status).toBe("draft");
  expect(proposal!.proposal_versions[0]!.intake).toMatchObject({ salesperson_name: "Test browserseller" });
  expect(proposal!.proposal_versions[0]!.intake).not.toHaveProperty("owner_id");
});

test("T48 an approver cannot open the form or call its action, and another site cannot either", async ({ form, approver, browser, baseURL }) => {
  const { body, send } = await captureSave(form, newCompany());
  const data = JSON.stringify([{ ...body, submissionKey: randomUUID() }]);
  expect((await send(data, { origin: "https://evil.example" })).status()).toBeGreaterThanOrEqual(400);

  await form.context().clearCookies();
  await form.context().addCookies(approver.cookies);
  expect(await (await send(data)).text()).toContain("Only salespeople can create proposals");
  const context = await browser.newContext({ baseURL });
  await context.addCookies(approver.cookies);
  const page = await context.newPage();
  await page.goto("/proposals/new");
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name: "New proposal" })).toHaveCount(0);
  await context.close();
});

test("T41 signed out: the page redirects and the action saves nothing", async ({ form, seller }) => {
  const { body, send } = await captureSave(form, newCompany());
  const company = newCompany();
  await form.context().clearCookies();
  const response = await send(JSON.stringify([{ ...body, submissionKey: randomUUID(), values: { ...body.values, company_name: company } }]));
  expect(await response.text()).toContain("Your session has ended");
  expect(await savedProposals(seller, company)).toEqual([]);
  await form.goto("/proposals/new");
  await expect(form).toHaveURL(/\/login\?next=/);
});

for (const [name, breakSession] of [["missing", "clear"], ["no longer valid", "corrupt"]] as const) {
  test(`T73 (new form) session ${name}: the text is kept, and saving works after signing in again`, async ({ form, seller }) => {
    const company = newCompany();
    await fillNames(form, company);
    await form.context().clearCookies();
    if (breakSession === "corrupt") await form.context().addCookies(seller.cookies.map((cookie) => ({ ...cookie, value: "base64-e30" })));
    await save(form).click();
    await expect(summary(form)).toContainText("Your session has ended");
    await expect(form).toHaveURL(/\/proposals\/new$/);
    await expect(form.getByLabel("Company name")).toHaveValue(company);
    expect(await savedProposals(seller, company)).toEqual([]);
    await form.context().addCookies(seller.cookies);
    await save(form).click();
    await expectSaved(form, company);
  });
}

test("T73 (new form) a session that needs renewing is renewed, and the save succeeds", async ({ form, seller }) => {
  const company = newCompany();
  await fillNames(form, company);
  // Mark the session as expired, so it must be renewed using its refresh token.
  const parts = seller.cookies.filter((cookie) => cookie.name.includes("auth-token")).sort((a, b) => a.name.localeCompare(b.name));
  const session = JSON.parse(Buffer.from(parts.map((cookie) => cookie.value).join("").replace("base64-", ""), "base64url").toString());
  const value = `base64-${Buffer.from(JSON.stringify({ ...session, expires_at: 1, expires_in: 0 })).toString("base64url")}`;
  await form.context().clearCookies();
  await form.context().addCookies(parts.map((cookie, index) => ({
    ...cookie, value: value.slice(index * 3180, index === parts.length - 1 ? undefined : (index + 1) * 3180),
  })));
  await save(form).click();
  await expectSaved(form, company);
  const renewed = (await form.context().cookies()).filter((cookie) => cookie.name.includes("auth-token")).map((cookie) => cookie.value).join("");
  expect(JSON.parse(Buffer.from(renewed.replace("base64-", ""), "base64url").toString()).expires_at).toBeGreaterThan(Date.now() / 1000);
});

test("T103 call dates: future refused, old warned but saved, half-typed refused", async ({ form }) => {
  const company = newCompany();
  const date = form.getByLabel("Date of call");
  await fillNames(form, company);
  await date.fill("2099-01-01");
  await save(form).click();
  await expect(form.locator("#date_of_call-error")).toContainText("cannot be in the future");
  await date.fill("");
  await date.focus();
  await form.keyboard.type("12");
  await save(form).click();
  await expect(form.locator("#date_of_call-error")).toHaveText("Enter a real date.");
  await date.fill("2025-01-15");
  await expect(form.locator("#date_of_call-warning")).toContainText("more than 90 days ago");
  await save(form).click();
  await expectSaved(form, company);
});

test("the saved message does not appear for someone else's or an unknown proposal", async ({ form }) => {
  await form.goto(`/dashboard?created=${randomUUID()}`);
  await expect(form.getByRole("heading", { name: "Your proposals" })).toBeVisible();
  await expect(form.getByRole("status")).toHaveCount(0);
});

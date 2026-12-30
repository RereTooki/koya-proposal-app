import { randomUUID } from "node:crypto";
import type { BrowserContext, Dialog, Page, Request } from "@playwright/test";
import { validateIntake } from "../../src/lib/intake/validate";
import { admin, saveVersion, sections, submittedProposal, type TestUser } from "../integration/helpers";
import { test as base, expect, fillSignIn } from "./fixtures";

const details = {
  client_name: "Amara Cole", client_email: "amara@example.com", date_of_call: "2026-12-20", client_needs_summary: "Orders are tracked by hand.",
  project_scope: "First scope", goals_and_objectives: "Fewer missed orders.", recommended_services: "Design and build.",
  price_type: "fixed", currency: "NGN", price_min: "5,000,000.05",
};
const isAction = (request: Request) => request.method() === "POST" && "next-action" in request.headers();
const scope = (page: Page) => page.getByLabel("Project scope");
const save = (page: Page) => page.getByRole("button", { name: "Save new version" });
const alert = (page: Page) => page.locator("form [role=alert]");
const keptDrafts = (page: Page) => page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("proposal-draft:")).length);

/** Answers every "leave this page?" question the same way, and records what was asked. */
function answerDialogs(page: Page, accept: boolean) {
  const seen: string[] = [];
  page.removeAllListeners("dialog");
  page.on("dialog", (dialog: Dialog) => { seen.push(dialog.type()); void (accept ? dialog.accept() : dialog.dismiss()); });
  return seen;
}
async function versions(user: TestUser, id: string) {
  const { data, error } = await user.client.from("proposal_versions").select("version_number, change_kind, content_hash, intake, sections, commercial_terms").eq("proposal_id", id).order("version_number");
  if (error) throw error;
  return data;
}
async function openEditor(page: Page, id: string) {
  await page.goto(`/proposals/${id}/edit`);
  await expect(save(page)).toBeEnabled();
}
async function newDraft(owner: TestUser, changes: Record<string, string> = {}) {
  const company = `Test Harbour ${randomUUID().slice(0, 8)}`;
  const checked = validateIntake({ ...details, company_name: company, ...changes });
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: owner.id, p_submission_key: randomUUID(), p_intake: { ...checked.intake, salesperson_name: "Test browserseller" } });
  if (error) throw error;
  return { id: data[0].proposal_id as string, company };
}

const test = base.extend<{ draft: { id: string; company: string }; editor: Page; openContext: (user: { cookies: Parameters<BrowserContext["addCookies"]>[0] }) => Promise<Page> }>({
  draft: async ({ seller }, provide) => provide(await newDraft(seller)),
  /** The edit page of a new draft, opened by its owner. */
  editor: async ({ page, context, seller, draft }, provide) => {
    await context.addCookies(seller.cookies);
    await openEditor(page, draft.id);
    await provide(page);
  },
  /** A separate browser session for the given account. */
  openContext: async ({ browser, baseURL }, provide) => {
    const contexts: BrowserContext[] = [];
    await provide(async ({ cookies }) => {
      const context = await browser.newContext({ baseURL });
      contexts.push(context);
      await context.addCookies(cookies);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

test("the proposal page shows every detail, what is missing and the history", async ({ editor, draft }) => {
  await editor.goto("/dashboard");
  await editor.getByRole("link", { name: draft.company }).click();
  await expect(editor.getByRole("heading", { level: 1 })).toHaveText(draft.company);
  const list = editor.getByRole("region", { name: "Proposal details" });
  for (const text of ["Amara Cole", "amara@example.com", "20 December 2026", "Test browserseller", "Orders are tracked by hand.", "First scope", "Fewer missed orders.", "Design and build.", "₦5,000,000.05 (NGN)"]) {
    await expect(list).toContainText(text);
  }
  await expect(list).toContainText("Not recorded yet");
  await expect(editor.getByRole("region", { name: "Needed before submission" }).getByRole("listitem")).toHaveText(["Proposed timeline"]);
  await expect(editor.getByText("Version 1", { exact: true })).toBeVisible();
  await expect(editor.getByText("Draft", { exact: true })).toBeVisible();
  await expect(editor.getByRole("region", { name: "History" })).toContainText("proposal created");
  await editor.getByRole("link", { name: "Edit" }).click();
  await expect(scope(editor)).toHaveValue("First scope");
  await expect(editor.getByLabel("Amount")).toHaveValue("5,000,000.05");
});

test("saving an edit adds a version, leaves the old one untouched and is recorded", async ({ editor, draft, seller }) => {
  const before = await versions(seller, draft.id);
  await scope(editor).fill("Second scope");
  await editor.getByLabel("Proposed timeline").fill("8 weeks");
  await save(editor).click();
  await editor.waitForURL(`**/proposals/${draft.id}?saved=2`);
  await expect(editor.getByRole("status")).toContainText("Version 2 saved");
  await expect(editor.getByRole("region", { name: "History" })).toContainText("Version 2 saved: call details edited");
  const after = await versions(seller, draft.id);
  expect(after).toHaveLength(2);
  expect(after[0]).toEqual(before[0]);
  expect(after[1]!.intake).toEqual({ ...before[0]!.intake, project_scope: "Second scope", proposed_timeline: "8 weeks" });
  expect(await keptDrafts(editor)).toBe(0);
});

test("saving without a change adds nothing, and invalid text is refused by the same rules", async ({ editor, draft, seller }) => {
  await save(editor).click();
  await expect(alert(editor)).toContainText("There are no changes to save");
  await editor.getByLabel("Client email").fill("amara@");
  await editor.getByLabel("Client name").fill(" ");
  await save(editor).click();
  await expect(alert(editor).getByRole("listitem")).toHaveCount(2);
  expect(await versions(seller, draft.id)).toHaveLength(1);
});

test("changing the price of a confirmed proposal un-confirms it and keeps the written text", async ({ page, context, seller }) => {
  await context.addCookies(seller.cookies);
  const { id } = await newDraft(seller, { proposed_timeline: "8 weeks" });
  const [first] = await versions(seller, id);
  const written = await saveVersion(seller.id, id, 1, { p_intake: first!.intake });
  expect(written.data![0].status).toBe("ready_for_review");
  await openEditor(page, id);
  await page.getByLabel("Amount").fill("6,000,000");
  await save(page).click();
  await page.waitForURL("**?saved=3");
  const latest = (await versions(seller, id))[2]!;
  expect(latest.sections).toEqual(sections);
  expect(latest.commercial_terms.map((term: { status: string }) => term.status)).toEqual(["unresolved", "confirmed"]);
  await expect(page.getByText("Needs clarification", { exact: true })).toBeVisible();
});

test("T42 another salesperson cannot open, edit or save the proposal", async ({ editor, draft, seller, otherSeller, openContext }) => {
  const other = await openContext(otherSeller);
  for (const path of [`/proposals/${draft.id}`, `/proposals/${draft.id}/edit`, `/proposals/${randomUUID()}`, "/proposals/not-an-id"]) {
    const response = await other.goto(path);
    expect(response?.status()).toBe(404);
    await expect(other.getByRole("heading", { name: "Proposal not found" })).toBeVisible();
    expect(await other.content()).not.toContain(draft.company);
  }
  await scope(editor).fill("Real change");
  const [request] = await Promise.all([editor.waitForRequest(isAction), save(editor).click()]);
  await editor.waitForURL("**?saved=2");
  const [body] = JSON.parse(request.postData()!) as [Record<string, unknown>];
  const action = (await request.allHeaders())["next-action"]!;
  const send = async (page: Page, changes: Record<string, unknown>) => (await page.request.post(`/proposals/${draft.id}/edit`, {
    data: JSON.stringify([{ ...body, expectedVersion: 2, ...changes }]), maxRedirects: 0,
    headers: { "next-action": action, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: new URL(editor.url()).origin },
  })).text();
  expect(await send(other, { userId: otherSeller.id })).toContain("does not exist, or you do not have access");
  expect(await send(other, {})).toContain("opened by a different account");
  // T71: malformed requests from the real owner.
  for (const changes of [{ expectedVersion: 0 }, { expectedVersion: "2" }, { proposalId: "x" }, { values: null }, { values: { client_name: ["x"] } }]) {
    expect(await send(editor, changes)).toContain('"ok":false');
  }
  expect(await send(editor, { expectedVersion: 99 })).toContain('"ok":false');
  expect(await versions(seller, draft.id)).toHaveLength(2);
});

test("T43 and T102 an approver sees only what was submitted, and cannot edit", async ({ seller, approver, draft, openContext }) => {
  const page = await openContext(approver);
  expect((await page.goto(`/proposals/${draft.id}`))?.status()).toBe(404);
  const { id } = await submittedProposal(seller).then((item) => ({ id: item.proposalId }));
  const [, second] = await versions(seller, id);
  const later = await saveVersion(seller.id, id, 2, { p_intake: { ...second!.intake, company_name: "Unsent Company", project_scope: "Unsent scope" } });
  expect(later.error).toBeNull();
  for (const path of [`/proposals/${id}`, `/proposals/${id}?version=3`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Harbour Ltd");
    await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
    await expect(page.getByText("can no longer be decided")).toBeVisible();
    await expect(page.getByRole("region", { name: "History" })).toContainText("Version 2 submitted for approval");
    expect(await page.content()).not.toMatch(/Unsent|Version 3/);
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
  }
  expect((await page.goto(`/proposals/${id}/edit`))?.status()).toBe(404);
});

test("T41 signed-out visitors are sent to sign in", async ({ page, draft }) => {
  for (const path of [`/proposals/${draft.id}`, `/proposals/${draft.id}/edit`]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(await page.content()).not.toContain(draft.company);
  }
});

test("T70 script text is shown as text on the proposal and edit pages", async ({ editor, draft }) => {
  const script = `<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
  await scope(editor).fill(script);
  await editor.getByLabel("Client name").fill(script);
  await save(editor).click();
  await editor.waitForURL("**?saved=2");
  await expect(editor.getByRole("region", { name: "Proposal details" })).toContainText(script);
  await openEditor(editor, draft.id);
  await expect(scope(editor)).toHaveValue(script);
  expect(await editor.evaluate(() => "hacked" in window)).toBe(false);
});

test("T17 refresh warns, then restores the text; discarding removes it", async ({ editor, draft, seller }) => {
  await scope(editor).fill("Unsaved scope");
  const asked = answerDialogs(editor, true);
  await editor.reload();
  expect(asked).toEqual(["beforeunload"]);
  await expect(editor.getByRole("status")).toContainText("unsaved changes");
  await expect(editor.getByRole("status")).toContainText("not saved yet");
  await expect(scope(editor)).toHaveValue("Unsaved scope");
  expect(await versions(seller, draft.id)).toHaveLength(1);
  await editor.getByRole("button", { name: "Discard unsaved changes" }).click();
  await expect(scope(editor)).toHaveValue("First scope");
  expect(await keptDrafts(editor)).toBe(0);
  asked.length = 0;
  await editor.reload();
  await expect(save(editor)).toBeEnabled();
  expect(asked).toEqual([]);
  await expect(editor.getByRole("status")).toHaveCount(0);
});

test("T17 closing the tab warns and can be stopped", async ({ editor }) => {
  await scope(editor).fill("Unsaved scope");
  const asked = answerDialogs(editor, false);
  await editor.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await expect(scope(editor)).toHaveValue("Unsaved scope");
});

test("T17 links and the Back button ask first, and the text is there on return", async ({ editor, draft }) => {
  await editor.goto(`/proposals/${draft.id}`);
  await editor.getByRole("link", { name: "Edit" }).click();
  await expect(save(editor)).toBeEnabled();
  await scope(editor).fill("Unsaved scope");
  let asked = answerDialogs(editor, false);
  await editor.getByRole("link", { name: "Koya Talent Proposals" }).click();
  await editor.evaluate(() => history.back());
  await expect.poll(() => asked).toEqual(["confirm", "confirm"]);
  await expect(editor).toHaveURL(/\/edit$/);
  await expect(scope(editor)).toHaveValue("Unsaved scope");

  asked = answerDialogs(editor, true);
  await editor.evaluate(() => history.back());
  await expect(editor).toHaveURL(new RegExp(`/proposals/${draft.id}$`));
  await editor.getByRole("link", { name: "Edit" }).click();
  await expect(scope(editor)).toHaveValue("Unsaved scope");
  await editor.getByRole("link", { name: "Koya Talent Proposals" }).click();
  await expect(editor).toHaveURL(/\/dashboard$/);
  expect(asked).toEqual(["confirm", "confirm"]);

  await openEditor(editor, draft.id);
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(editor).toHaveURL(new RegExp(`/proposals/${draft.id}$`));
  expect(await keptDrafts(editor)).toBe(0);
});

test("T17 signing out asks, then clears the text in every tab, and another account never sees it", async ({ editor, draft, otherSeller, seller, openContext }) => {
  // A session of its own, because signing out ends it.
  const page = await openContext({ cookies: [] });
  await page.goto(`/login?next=/proposals/${draft.id}/edit`);
  await fillSignIn(page, seller);
  await expect(save(page)).toBeEnabled();
  const secondTab = await page.context().newPage();
  await openEditor(secondTab, draft.id);
  await scope(secondTab).fill("Second tab");
  await scope(page).fill("Unsaved scope");
  await expect.poll(() => keptDrafts(secondTab)).toBe(1);
  let asked = answerDialogs(page, false);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect.poll(() => asked).toEqual(["confirm"]);
  await expect(scope(page)).toHaveValue("Unsaved scope");
  asked = answerDialogs(page, true);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await keptDrafts(page)).toBe(0);
  await expect.poll(() => keptDrafts(secondTab)).toBe(0);

  // Text left behind without signing out is removed when a different account signs in.
  await scope(editor).fill("Left behind");
  await editor.context().clearCookies();
  answerDialogs(editor, true);
  await editor.goto("/login");
  expect(await keptDrafts(editor)).toBe(1);
  await fillSignIn(editor, otherSeller);
  await expect(editor).toHaveURL(/\/dashboard$/);
  await expect.poll(() => keptDrafts(editor)).toBe(0);
});

test("T17 and T16 a new proposal survives a lost reply and a refresh, and is saved once", async ({ form, seller }) => {
  const company = `Test Harbour ${randomUUID().slice(0, 8)}`;
  await form.getByLabel("Client name").fill("Amara Cole");
  await form.getByLabel("Company name").fill(company);
  let drop = true;
  await form.route("**/proposals/new", async (route) => {
    if (!isAction(route.request()) || !drop) return route.continue();
    drop = false;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await form.getByRole("button", { name: "Save draft" }).click();
  await expect(alert(form)).toContainText("could not confirm");
  answerDialogs(form, true);
  await form.reload();
  await expect(form.getByLabel("Company name")).toHaveValue(company);
  await form.getByRole("button", { name: "Save draft" }).click();
  await form.waitForURL("**/dashboard?created=*");
  const { data } = await seller.client.from("proposals").select("id").eq("company_name", company);
  expect(data).toHaveLength(1);
});

test("T18 the second session gets a conflict, keeps its text and can combine both", async ({ editor, draft, seller, openContext }) => {
  const second = await openContext(seller);
  await openEditor(second, draft.id);
  await scope(editor).fill("Scope from the first session");
  await editor.getByLabel("Proposed timeline").fill("8 weeks");
  await scope(second).fill("Scope from the second session");
  await second.getByLabel("Goals and objectives").fill("Goals from the second session");

  await save(editor).click();
  await editor.waitForURL("**?saved=2");
  await save(second).click();
  await expect(alert(second)).toContainText("A newer version was saved after you opened this one, so your changes were not saved");
  await expect(alert(second)).toContainText("Version 2 was saved by you, in another tab or on another device");
  await expect(scope(second)).toHaveValue("Scope from the second session");
  expect(await versions(seller, draft.id)).toHaveLength(2);
  // Trying again without combining is refused again.
  await save(second).click();
  await expect(alert(second)).toContainText("A newer version was saved");
  expect(await versions(seller, draft.id)).toHaveLength(2);

  await expect(second.getByText("You are editing version 1.")).toBeVisible();
  await second.getByRole("button", { name: "Load version 2 and add my changes" }).click();
  await expect(second.getByText("You are editing version 2.")).toBeVisible();
  await expect(second.getByLabel("Proposed timeline")).toHaveValue("8 weeks");
  await expect(second.getByLabel("Goals and objectives")).toHaveValue("Goals from the second session");
  const choice = second.getByRole("group", { name: "Project scope" });
  await expect(choice).toContainText("Scope from the first session");
  await expect(choice).toContainText("Scope from the second session");
  await save(second).click();
  await expect(alert(second)).toContainText("First choose which text to keep");
  // The open choice survives a refresh.
  answerDialogs(second, true);
  await second.reload();
  await expect(choice).toContainText("Scope from the first session");
  await choice.getByRole("button", { name: "Use version 2" }).click();
  await expect(scope(second)).toHaveValue("Scope from the first session");
  await save(second).click();
  await second.waitForURL("**?saved=3");

  const all = await versions(seller, draft.id);
  expect(all.map((item) => item.intake.project_scope)).toEqual(["First scope", "Scope from the first session", "Scope from the first session"]);
  expect(all[2]!.intake).toMatchObject({ proposed_timeline: "8 weeks", goals_and_objectives: "Goals from the second session" });
});

test("T18 the second session can keep its own text, or discard it", async ({ editor, draft, seller, openContext }) => {
  const [keep, drop] = await Promise.all([openContext(seller), openContext(seller)]);
  await Promise.all([openEditor(keep, draft.id), openEditor(drop, draft.id)]);
  await scope(keep).fill("Keep this");
  await scope(drop).fill("Drop this");
  await scope(editor).fill("First session");
  await save(editor).click();
  await editor.waitForURL("**?saved=2");

  await save(drop).click();
  answerDialogs(drop, true);
  await drop.getByRole("button", { name: "Discard my changes" }).click();
  await expect(scope(drop)).toHaveValue("First session");
  expect(await keptDrafts(drop)).toBe(0);

  await save(keep).click();
  await keep.getByRole("button", { name: "Load version 2 and add my changes" }).click();
  await keep.getByRole("button", { name: "Keep mine" }).click();
  await save(keep).click();
  await keep.waitForURL("**?saved=3");
  expect((await versions(seller, draft.id)).map((item) => item.intake.project_scope)).toEqual(["First scope", "First session", "Keep this"]);
});

test("T18 a lost reply is not mistaken for someone else's change", async ({ editor, draft, seller }) => {
  let drop = true;
  await editor.route("**/edit", async (route) => {
    if (!isAction(route.request()) || !drop) return route.continue();
    drop = false;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await scope(editor).fill("Saved, but the reply was lost");
  await save(editor).click();
  await expect(alert(editor)).toContainText("could not confirm");
  await save(editor).click();
  await editor.waitForURL("**?saved=2");
  expect(await versions(seller, draft.id)).toHaveLength(2);
});

test("T73 session ends while editing: text kept, wrong account refused, then saved after signing in", async ({ editor, draft, seller, otherSeller }) => {
  await scope(editor).fill("Typed before the session ended");
  await editor.context().clearCookies();
  await save(editor).click();
  await expect(alert(editor)).toContainText("Your session has ended, so nothing was saved");
  await expect(scope(editor)).toHaveValue("Typed before the session ended");

  const [wrong] = await Promise.all([editor.context().waitForEvent("page"), editor.getByRole("link", { name: "Sign in using a new tab" }).click()]);
  await fillSignIn(wrong, otherSeller);
  await wrong.waitForURL("**/dashboard");
  await save(editor).click();
  await expect(alert(editor)).toContainText("opened by a different account. Nothing was saved");
  await expect(scope(editor)).toHaveValue("Typed before the session ended");
  expect(await versions(seller, draft.id)).toHaveLength(1);

  await wrong.getByRole("button", { name: "Sign out" }).click();
  await wrong.waitForURL("**/login");
  await fillSignIn(wrong, seller);
  await wrong.waitForURL("**/dashboard");
  await save(editor).click();
  await editor.waitForURL("**?saved=2");
  expect((await versions(seller, draft.id))[1]!.intake.project_scope).toBe("Typed before the session ended");
});

test("T73 refreshing after the session ends leads through sign-in and back to the restored text", async ({ editor, draft, seller }) => {
  await scope(editor).fill("Typed before the session ended");
  await editor.context().clearCookies();
  answerDialogs(editor, true);
  await editor.reload();
  await expect(editor).toHaveURL(/\/login\?next=/);
  await fillSignIn(editor, seller);
  await expect(editor).toHaveURL(new RegExp(`/proposals/${draft.id}/edit$`));
  await expect(scope(editor)).toHaveValue("Typed before the session ended");
  await expect(editor.getByRole("status")).toContainText("restored");
});

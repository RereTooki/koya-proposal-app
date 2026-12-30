import { randomUUID } from "node:crypto";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { validateIntake } from "../../src/lib/intake/validate";
import { admin, saveVersion, submittedProposal, type TestUser } from "../integration/helpers";
import { test as base, expect, fillSignIn } from "./fixtures";

const details = {
  client_name: "Amara Cole", client_email: "amara@example.com", date_of_call: "2026-12-20", client_needs_summary: "Orders are tracked by hand.",
  project_scope: "First scope", goals_and_objectives: "Fewer missed orders.", recommended_services: "Design and build.",
  proposed_timeline: "8 weeks", price_type: "fixed", currency: "NGN", price_min: "5,000,000",
};
const isAction = (request: Request) => request.method() === "POST" && "next-action" in request.headers();
const restoreButton = (page: Page) => page.getByRole("button", { name: "Restore this version" });
const confirmButton = (page: Page) => page.getByRole("button", { name: "Yes, restore version 1" });
const alert = (page: Page) => page.locator("main [role=alert]");

async function versions(user: TestUser, id: string) {
  const { data, error } = await user.client.from("proposal_versions").select("*").eq("proposal_id", id).order("version_number");
  if (error) throw error;
  return data;
}
/** Version 1, then two edits that change the scope. */
async function threeVersions(owner: TestUser) {
  const company = `Test Harbour ${randomUUID().slice(0, 8)}`;
  const checked = validateIntake({ ...details, company_name: company });
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  const intake = { ...checked.intake, salesperson_name: "Test browserseller" };
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: owner.id, p_submission_key: randomUUID(), p_intake: intake });
  if (error) throw error;
  const id = data[0].proposal_id as string;
  for (const [expected, scope] of [[1, "Second scope"], [2, "Third scope"]] as const) {
    const saved = await saveVersion(owner.id, id, expected, { p_intake: { ...intake, project_scope: scope }, p_change_kind: "intake", p_sections: {}, p_terms: [] });
    if (saved.error) throw saved.error;
  }
  return { id, company, intake };
}

const test = base.extend<{ proposal: Awaited<ReturnType<typeof threeVersions>>; old: Page; openContext: (user: { cookies: Parameters<BrowserContext["addCookies"]>[0] }) => Promise<Page> }>({
  proposal: async ({ seller }, provide) => provide(await threeVersions(seller)),
  /** Version 1 of a three-version proposal, opened by its owner. */
  old: async ({ page, context, seller, proposal }, provide) => {
    await context.addCookies(seller.cookies);
    await page.goto(`/proposals/${proposal.id}/versions/1`);
    await provide(page);
  },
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

test("T104 and T105 the history lists every version and opens a read-only copy", async ({ old, proposal }) => {
  await old.goto(`/proposals/${proposal.id}`);
  await old.getByRole("link", { name: "Version history" }).click();
  const items = old.getByRole("list", { name: "Versions" }).getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("Current");
  await expect(items.nth(0)).toContainText("Changed: Project scope");
  await expect(items.nth(2)).toContainText("Proposal created", { ignoreCase: true });
  await expect(items.nth(2)).toContainText("Test browserseller");
  await expect(items.nth(1)).not.toContainText("Current");

  await items.nth(2).getByRole("link", { name: "Version 1" }).click();
  await expect(old.getByRole("heading", { level: 1 })).toHaveText(`Version 1: ${proposal.company}`);
  await expect(old.getByText("Saved by Test browserseller")).toContainText(". Proposal created.");
  const list = old.getByRole("region", { name: "Proposal details" });
  for (const text of ["Amara Cole", "amara@example.com", "20 December 2026", "Orders are tracked by hand.", "First scope", "Fewer missed orders.", "Design and build.", "8 weeks", "₦5,000,000 (NGN)"]) {
    await expect(list).toContainText(text);
  }
  await expect(old.getByText("This is an older version")).toContainText("The current version is 3");
  await expect(old.locator("main input, main textarea, main select")).toHaveCount(0);
  await expect(old.getByRole("link", { name: "Edit" })).toHaveCount(0);

  await old.goto(`/proposals/${proposal.id}/versions/3`);
  await expect(old.getByText("This is the current version.")).toBeVisible();
  await expect(restoreButton(old)).toHaveCount(0);
  for (const n of ["9", "0", "01", "x"]) expect((await old.goto(`/proposals/${proposal.id}/versions/${n}`))?.status()).toBe(404);
});

test("T106 restoring asks first, then adds version 4 and leaves the others unchanged", async ({ old, proposal, seller }) => {
  const before = await versions(seller, proposal.id);
  const posted: string[] = [];
  old.on("request", (request) => { if (isAction(request)) posted.push(request.url()); });
  await restoreButton(old).click();
  await expect(old.getByRole("region", { name: "Confirm restore" })).toContainText("A new version 4 is created");
  await old.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmButton(old)).toHaveCount(0);
  expect(posted).toEqual([]);

  await restoreButton(old).click();
  await confirmButton(old).dblclick();
  await old.waitForURL(`**/proposals/${proposal.id}?saved=4&from=1`);
  await expect(old.getByRole("status")).toContainText("Version 4 saved, restored from version 1");
  await expect(old.getByRole("region", { name: "Proposal details" })).toContainText("First scope");
  const history = old.getByRole("region", { name: "History" });
  await expect(history).toContainText("Version 4 saved: restored from version 1");
  await expect(history.getByText("Version 4 saved")).toHaveCount(1);
  expect(posted).toHaveLength(1);

  const after = await versions(seller, proposal.id);
  expect(after).toHaveLength(4);
  expect(after.slice(0, 3)).toEqual(before);
  expect(after[3]!.intake).toEqual(before[0]!.intake);
  await old.getByRole("link", { name: "Version history" }).click();
  await expect(old.getByRole("listitem").first()).toContainText("Restored from version 1", { ignoreCase: true });
});

test("T107 others cannot see or restore versions, and approvers see submitted ones only", async ({ old, proposal, seller, otherSeller, approver, openContext }) => {
  const other = await openContext(otherSeller);
  const reviewer = await openContext(approver);
  for (const page of [other, reviewer]) {
    for (const path of ["versions", "versions/1"]) {
      expect((await page.goto(`/proposals/${proposal.id}/${path}`))?.status()).toBe(404);
      expect(await page.content()).not.toContain(proposal.company);
    }
  }

  await restoreButton(old).click();
  const [request] = await Promise.all([old.waitForRequest(isAction), confirmButton(old).click()]);
  await old.waitForURL("**?saved=4&from=1");
  const [body] = JSON.parse(request.postData()!) as [Record<string, unknown>];
  const action = (await request.allHeaders())["next-action"]!;
  const send = async (page: Page, changes: Record<string, unknown>) => (await page.request.post(`/proposals/${proposal.id}/versions/1`, {
    data: JSON.stringify([{ ...body, sourceVersion: 2, expectedVersion: 4, ...changes }]), maxRedirects: 0,
    headers: { "next-action": action, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: new URL(old.url()).origin },
  })).text();
  expect(await send(other, { userId: otherSeller.id })).toContain("does not exist, or you do not have access");
  expect(await send(reviewer, { userId: approver.id })).toContain("does not exist, or you do not have access");
  expect(await send(other, {})).toContain("opened by a different account");
  for (const changes of [{ sourceVersion: 0 }, { sourceVersion: "2" }, { proposalId: "x" }, { expectedVersion: null }, { sourceVersion: 99 }]) {
    expect(await send(old, changes)).toContain('"ok":false');
  }
  expect(await versions(seller, proposal.id)).toHaveLength(4);

  // F6: an approver sees the submitted version 2, and nothing about later ones.
  const submitted = await submittedProposal(seller);
  const later = await saveVersion(seller.id, submitted.proposalId, 2, { p_intake: { ...proposal.intake, company_name: "Unsent Company" } });
  expect(later.error).toBeNull();
  await reviewer.goto(`/proposals/${submitted.proposalId}/versions`);
  await expect(reviewer.getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(1);
  await expect(reviewer.getByRole("list", { name: "Versions" })).toContainText("Version 2");
  expect(await reviewer.content()).not.toMatch(/Unsent|Version 3|Version 1|Current/);
  await reviewer.goto(`/proposals/${submitted.proposalId}/versions/2`);
  await expect(reviewer.getByRole("region", { name: "Proposal details" })).toContainText("Test Harbour Ltd");
  await expect(restoreButton(reviewer)).toHaveCount(0);
  expect(await reviewer.content()).not.toMatch(/Unsent|current version/i);
  for (const n of [1, 3]) expect((await reviewer.goto(`/proposals/${submitted.proposalId}/versions/${n}`))?.status()).toBe(404);
});

test("T108 a restore from an out-of-date page is refused, not reported as done", async ({ old, proposal, seller }) => {
  const saved = await saveVersion(seller.id, proposal.id, 3, { p_intake: { ...proposal.intake, project_scope: "Newer" }, p_sections: {}, p_terms: [] });
  expect(saved.error).toBeNull();
  await restoreButton(old).click();
  await confirmButton(old).click();
  await expect(alert(old)).toContainText("A newer version was saved after you opened this page, so nothing was restored");
  await expect(old).toHaveURL(/versions\/1$/);
  expect(await versions(seller, proposal.id)).toHaveLength(4);
});

test("T108 a lost reply is reported honestly, and trying again adds nothing", async ({ old, proposal, seller }) => {
  let drop = true;
  await old.route("**/versions/1", async (route) => {
    if (!isAction(route.request()) || !drop) return route.continue();
    drop = false;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await restoreButton(old).click();
  await confirmButton(old).click();
  await expect(alert(old)).toContainText("could not confirm");
  await confirmButton(old).click();
  await old.waitForURL("**?saved=4&from=1");
  expect(await versions(seller, proposal.id)).toHaveLength(4);
});

test("an ended session restores nothing, and it works after signing in again", async ({ old, proposal, seller }) => {
  await old.context().clearCookies();
  await restoreButton(old).click();
  await confirmButton(old).click();
  await expect(alert(old)).toContainText("Your session has ended, so nothing was saved");
  expect(await versions(seller, proposal.id)).toHaveLength(3);
  const [signIn] = await Promise.all([old.context().waitForEvent("page"), old.getByRole("link", { name: "Sign in using a new tab" }).click()]);
  await fillSignIn(signIn, seller);
  await signIn.waitForURL("**/dashboard");
  await confirmButton(old).click();
  await old.waitForURL("**?saved=4&from=1");
  expect(await versions(seller, proposal.id)).toHaveLength(4);
});

test("T18 an editor left open cannot overwrite a restore", async ({ old, proposal, seller }) => {
  const editor = await old.context().newPage();
  await editor.goto(`/proposals/${proposal.id}/edit`);
  await editor.getByLabel("Goals and objectives").fill("Typed before the restore");
  await restoreButton(old).click();
  await confirmButton(old).click();
  await old.waitForURL("**?saved=4&from=1");
  await editor.getByRole("button", { name: "Save new version" }).click();
  await expect(editor.locator("form [role=alert]")).toContainText("A newer version was saved");
  await expect(editor.getByLabel("Goals and objectives")).toHaveValue("Typed before the restore");
  expect(await versions(seller, proposal.id)).toHaveLength(4);
});

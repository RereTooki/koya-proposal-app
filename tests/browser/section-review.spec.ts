import { randomUUID } from "node:crypto";
import type { Browser, Page, Request } from "@playwright/test";
import { checkCommitments } from "../../src/lib/generation/commitments";
import { buildTerms, writeAppParts } from "../../src/lib/generation/sections";
import { readStoredIntake } from "../../src/lib/intake/stored";
import { goodText } from "../claude-stub";
import { admin, intake, submitVersion } from "../integration/helpers";
import { test as base, expect, signIn, type Session } from "./fixtures";

// Phase 3.3 on screen: the real app and database, with a pretend Claude server.

const details = { ...intake, proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "INTERNAL-NOTE only" } };
const test = base.extend<{ owner: Session }>({
  owner: async ({ browser, baseURL, context }, provide) => {
    const user = await signIn(browser as Browser, baseURL!, "sectionowner", "salesperson");
    await context.addCookies(user.cookies);
    await provide(user);
  },
});

async function draft(user: Session, sectionBehaviour = "good") {
  const company = `Section ${randomUUID().slice(0, 8)}`;
  const content = { ...details, company_name: company, client_needs_summary: `Orders are missed because staff copy them by hand. [[section:${sectionBehaviour}]]` };
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: user.id, p_submission_key: randomUUID(), p_intake: content });
  if (error) throw error;
  return { id: data[0].proposal_id as string, company, content };
}
/** Text saved directly as version 2. It was not generated, so it counts as edited by hand. */
async function withText(user: Session, text: Partial<typeof goodText> = {}) {
  const made = await draft(user);
  const read = readStoredIntake(made.content);
  const sections = { ...goodText, ...text, ...writeAppParts(read) };
  const { error } = await admin.rpc("save_version", {
    p_actor_id: user.id, p_proposal_id: made.id, p_expected_version: 1, p_change_kind: "manual_edit", p_intake: made.content, p_sections: sections,
    p_terms: buildTerms(read, []), p_sources: [], p_flags: checkCommitments(sections, read),
  });
  if (error) throw error;
  return made;
}
async function generated(page: Page, user: Session, sectionBehaviour = "good") {
  const made = await draft(user, sectionBehaviour);
  await page.goto(`/proposals/${made.id}`);
  await page.getByRole("button", { name: "Generate proposal" }).click();
  await expect(page.getByText("The text was generated and saved as version 2.")).toBeVisible({ timeout: 20_000 });
  return made;
}
type Version = { version_number: number; sections: Record<string, string>; flags: { status: string; reason?: string }[]; commercial_terms: { status: string }[] };
const versions = async (id: string) => (await admin.from("proposal_versions").select("version_number, sections, flags, commercial_terms").eq("proposal_id", id).order("version_number")).data! as Version[];
const callsFor = async (company: string) => ((await (await fetch("http://127.0.0.1:3101/calls")).json()) as { company: string }[]).filter((call) => call.company === company).length;
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const saved = (page: Page, version: number) => page.getByText(`Version ${version} saved`, { exact: false }).first();
const isAction = (request: Request) => request.method() === "POST" && "next-action" in request.headers();

test("T04 (simulated) and T130 edit one section, regenerate another: only those two change", async ({ page, owner }) => {
  const made = await generated(page, owner);
  await button(page, "Edit Introduction").click();
  await expect(button(page, "Regenerate Deliverables")).toBeDisabled();
  await expect(button(page, "Generate again")).toBeDisabled();
  await page.locator("#edit-introduction").fill("Typed by a person.\n<script>window.hacked=1</script>");
  await page.screenshot({ path: "docs/screenshots/section-edit.png", fullPage: true });
  await button(page, "Save section").click();
  await expect(saved(page, 3)).toBeVisible();
  // T70: typed markup stays text.
  await expect(region(page, "Introduction")).toContainText("<script>window.hacked=1</script>");
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();

  await button(page, "Regenerate Deliverables").click();
  await expect(page.getByRole("group", { name: "Confirm regenerating Deliverables" })).toContainText("Every other section stays exactly as it is.");
  await button(page, "Yes, regenerate Deliverables").click();
  await expect(region(page, "Deliverables").getByRole("status")).toContainText("Deliverables was regenerated and saved as version 4.", { timeout: 20_000 });
  const [, v2, v3, v4] = await versions(made.id);
  expect(v3!.sections).toEqual({ ...v2!.sections, introduction: v3!.sections.introduction });
  expect(v4!.sections).toEqual({ ...v3!.sections, deliverables: v4!.sections.deliverables });
  expect(v4!.sections.deliverables).not.toBe(v3!.sections.deliverables);
  await expect(region(page, "History")).toContainText("Version 3 saved: Introduction edited");
  await expect(region(page, "History")).toContainText("Version 4 saved: Deliverables regenerated");
});

test("T27 a section edited by hand warns first, and the old words can be recovered", async ({ page, owner }) => {
  const made = await generated(page, owner);
  await button(page, "Edit Next Steps").click();
  await page.locator("#edit-next_steps").fill("My own closing words.");
  await button(page, "Save section").click();
  await expect(saved(page, 3)).toBeVisible();

  await button(page, "Regenerate Next Steps").click();
  await button(page, "Yes, regenerate Next Steps").click();
  const warning = page.getByRole("group", { name: "Confirm regenerating Next Steps" });
  await expect(warning).toContainText("Next Steps was edited by hand. Replace those words?");
  await page.screenshot({ path: "docs/screenshots/section-replace-warning.png", fullPage: true });
  await button(page, "Cancel").click();
  expect([(await versions(made.id)).length, await callsFor(made.company)]).toEqual([3, 1]);

  await button(page, "Regenerate Next Steps").click();
  await button(page, "Yes, regenerate Next Steps").click();
  await button(page, "Yes, replace the text").click();
  await expect(region(page, "Next Steps").getByRole("status")).toContainText("saved as version 4.", { timeout: 20_000 });
  await page.goto(`/proposals/${made.id}/versions/3`);
  await expect(region(page, "Next Steps")).toContainText("My own closing words.");
  await button(page, "Restore this version").click();
  await button(page, "Yes, restore version 3").click();
  await expect(saved(page, 5)).toBeVisible();
  await expect(region(page, "Next Steps")).toContainText("My own closing words.");
});

test("T26 (simulated) extra sections are refused on screen; T28 a double click starts one run", async ({ page, owner }) => {
  const made = await generated(page, owner, "extra_part");
  await button(page, "Regenerate Introduction").click();
  await button(page, "Yes, regenerate Introduction").dblclick();
  await expect(region(page, "Introduction").getByRole("alert")).toContainText("Your earlier version is unchanged.", { timeout: 20_000 });
  expect([(await versions(made.id)).length, await callsFor(made.company)]).toEqual([2, 2]);
});

test("T17 unsaved section text survives a refresh, and Cancel discards it", async ({ page, owner }) => {
  const made = await withText(owner);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => { dialogs.push(dialog.type()); void dialog.accept(); });
  await page.goto(`/proposals/${made.id}`);
  await button(page, "Edit Proposed Solution").click();
  await page.locator("#edit-project_scope").pressSequentially(" Extra words.");
  await page.reload();
  expect(dialogs).toEqual(["beforeunload"]);
  await expect(page.getByText("You have unsaved changes to this section.")).toBeVisible();
  await button(page, "Edit Proposed Solution").click();
  await expect(page.locator("#edit-project_scope")).toHaveValue(/Extra words\./);
  await expect(page.getByText("have been restored. They are not saved yet.")).toBeVisible();
  await button(page, "Cancel").click();
  await expect(region(page, "Proposed Solution")).not.toContainText("Extra words.");
  await expect(page.getByText("You have unsaved changes to this section.")).toHaveCount(0);
  expect((await versions(made.id)).length).toBe(2);
});

test("T18 a stale section edit cannot overwrite newer work, and keeps its text", async ({ page, context, owner }) => {
  const made = await withText(owner);
  const second = await context.newPage();
  for (const tab of [page, second]) await tab.goto(`/proposals/${made.id}`);
  await button(page, "Edit Introduction").click();
  await button(second, "Edit Introduction").click();
  await page.locator("#edit-introduction").fill("Saved first.");
  await second.locator("#edit-introduction").fill("Saved second.");
  await button(page, "Save section").click();
  await expect(saved(page, 3)).toBeVisible();
  await button(second, "Save section").click();
  await expect(region(second, "Newer version")).toContainText("Saved first.");
  await expect(second.locator("#edit-introduction")).toHaveValue("Saved second.");
  expect((await versions(made.id)).length).toBe(2 + 1);
  await button(second, "Keep my text for this section").click();
  await button(second, "Save section").click();
  await expect(saved(second, 4)).toBeVisible();
  expect((await versions(made.id)).map((version) => version.sections.introduction)).toEqual([undefined, goodText.introduction, "Saved first.", "Saved second."]);
});

test("T123 changing the price removes its confirmation, updates Pricing and flags the old price", async ({ page, owner }) => {
  const made = await withText(owner, { next_steps: "Please confirm the price of ₦5,000,000." });
  await page.goto(`/proposals/${made.id}`);
  const terms = region(page, "Price and timeline");
  await button(page, "Confirm this price").click();
  await expect(saved(page, 3)).toBeVisible();
  await button(page, "Confirm this timeline").click();
  await expect(saved(page, 4)).toBeVisible();
  await expect(terms.getByText("Confirmed", { exact: true })).toHaveCount(2);
  await expect(page.getByText("Ready for review", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/terms-confirmed.png", fullPage: true });

  await page.getByRole("link", { name: "Change pricing in call details" }).click();
  await page.locator("#price_min").fill("6,500,000.50");
  await button(page, "Save new version").click();
  await expect(saved(page, 5)).toBeVisible();
  await expect(region(page, "Pricing")).toContainText("Proposed price: ₦6,500,000.50 (NGN)");
  await expect(terms.locator("[data-term=price]")).toContainText("Not confirmed");
  await expect(terms.locator("[data-term=timeline]")).not.toContainText("Not confirmed");
  await expect(page.getByRole("group", { name: "Statements to check" })).toContainText("Next Steps: “₦5,000,000” — not found in the recorded details");
  expect((await versions(made.id))[3]!.commercial_terms.map((term) => term.status)).toEqual(["confirmed", "confirmed"]);
  await expect(page.locator("main")).toContainText("does not prove that anything is true");
});

test("T127 a flag needs a written reason, and the approver reads it", async ({ page, context, owner, approver }) => {
  const made = await withText(owner, { next_steps: "We guarantee it." });
  await page.goto(`/proposals/${made.id}`);
  await button(page, /^Dismiss “guarantee”/).click();
  const form = page.getByRole("form", { name: "Dismiss “guarantee”" });
  for (const reason of ["", "   ", "short"]) {
    await form.getByRole("textbox").fill(reason);
    await button(page, "Save reason and dismiss").click();
    await expect(form.getByRole("alert")).toContainText("Explain this in a short sentence, such as who agreed it and why. Nothing was saved.");
  }
  expect((await versions(made.id)).length).toBe(2);
  await form.getByRole("textbox").fill("The director agreed this on 20 December. <b>Bold</b>");
  await page.screenshot({ path: "docs/screenshots/flag-reason.png", fullPage: true });
  await button(page, "Save reason and dismiss").click();
  await expect(saved(page, 3)).toBeVisible();
  const dismissed = page.getByRole("group", { name: "Dismissed statements" });
  await expect(dismissed).toContainText("The director agreed this on 20 December. <b>Bold</b>");
  await expect(page.getByRole("group", { name: "Statements to check" })).toHaveCount(0);
  await button(page, "Confirm this price").click();
  await expect(saved(page, 4)).toBeVisible();
  await button(page, "Confirm this timeline").click();
  await expect(saved(page, 5)).toBeVisible();
  await page.goto(`/proposals/${made.id}/versions/2`);
  await expect(page.getByRole("group", { name: "Statements to check" })).toContainText("guarantee");

  const version = await owner.client.from("proposal_versions").select("id").eq("proposal_id", made.id).eq("version_number", 5).single();
  expect((await submitVersion(owner, made.id, version.data!.id, ["price", "timeline"])).error).toBeNull();
  await context.clearCookies();
  await context.addCookies(approver.cookies);
  await page.goto(`/proposals/${made.id}`);
  await expect(dismissed).toContainText("The director agreed this on 20 December.");
  await expect(region(page, "Price and timeline").getByText("Confirmed", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("button", { name: /Edit|Regenerate|Rebuild|Confirm|Dismiss|Withdraw/ })).toHaveCount(0);
  await page.screenshot({ path: "docs/screenshots/approver-reasons.png", fullPage: true });
});

test("T132 Timeline and Pricing cannot be typed over, and are rebuilt without Claude", async ({ page, owner }) => {
  const made = await withText(owner);
  await page.goto(`/proposals/${made.id}`);
  await expect(button(page, "Edit Pricing")).toHaveCount(0);
  await button(page, "Rebuild Pricing").click();
  await expect(region(page, "Pricing").getByRole("alert")).toContainText("Pricing already matches the call details");
  // Words the app did not write, as an older version might hold.
  const v2 = (await admin.from("proposal_versions").select("*").eq("proposal_id", made.id).eq("version_number", 2).single()).data!;
  await admin.rpc("save_version", { p_actor_id: owner.id, p_proposal_id: made.id, p_expected_version: 2, p_change_kind: "manual_edit", p_intake: v2.intake, p_sections: { ...v2.sections, pricing: "Agreed by phone." }, p_terms: v2.commercial_terms, p_sources: [], p_flags: [] });
  await page.reload();
  await button(page, "Confirm this price").click();
  await expect(region(page, "Price and timeline").getByRole("alert")).toContainText("Rebuild that section first");
  await button(page, "Rebuild Pricing").click();
  await expect(page.getByRole("group", { name: "Confirm rebuilding Pricing" })).toBeVisible();
  expect((await versions(made.id)).length).toBe(3);
  await button(page, "Yes, replace the text").click();
  await expect(saved(page, 4)).toBeVisible();
  expect((await versions(made.id))[3]!.sections).toEqual(v2.sections);
  expect(await callsFor(made.company)).toBe(0);
});

test("T48 and T71 the new actions refuse other people and malformed requests", async ({ page, browser, baseURL, owner, otherSeller, approver }) => {
  test.slow(); // About 30 real requests.
  const made = await withText(owner, { next_steps: "We guarantee it." });
  await page.goto(`/proposals/${made.id}`);
  const captured: { action: string; body: Record<string, unknown> }[] = [];
  page.on("request", (request) => { if (isAction(request)) captured.push({ action: request.headers()["next-action"]!, body: JSON.parse(request.postData()!)[0] }); });
  await button(page, "Edit Introduction").click();
  await page.locator("#edit-introduction").fill("Changed.");
  await button(page, "Save section").click();
  await expect(saved(page, 3)).toBeVisible();
  await button(page, "Confirm this price").click();
  await expect(saved(page, 4)).toBeVisible();
  await button(page, /^Dismiss “guarantee”/).click();
  await page.getByRole("form", { name: "Dismiss “guarantee”" }).getByRole("textbox").fill("The director agreed this.");
  await button(page, "Save reason and dismiss").click();
  await expect(saved(page, 5)).toBeVisible();
  await button(page, "Rebuild Pricing").click();
  await expect(region(page, "Pricing").getByRole("alert")).toBeVisible();
  expect(captured).toHaveLength(4);

  const contexts = await Promise.all([otherSeller, approver].map(async (user) => {
    const context = await browser.newContext({ baseURL });
    await context.addCookies(user.cookies);
    return { user, request: context.request, close: () => context.close() };
  }));
  const send = async (request: typeof page.request, action: string, body: object) => (await request.post(`/proposals/${made.id}`, {
    data: JSON.stringify([body]), maxRedirects: 0, headers: { "next-action": action, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: baseURL! },
  })).text();
  await Promise.all(captured.map(async ({ action, body }) => {
    const now = { ...body, expectedVersion: 5 };
    for (const { user, request } of contexts) {
      expect(await send(request, action, { ...now, userId: user.id })).toContain("does not exist, or you do not have access");
      expect(await send(request, action, now)).toContain("opened by a different account");
    }
    for (const bad of [{ ...now, expectedVersion: "5" }, { ...now, proposalId: "x" }, { ...now, extra: 1 }, { userId: body.userId }]) expect(await send(page.request, action, bad)).toContain('"ok":false');
  }));
  const [edit, confirm] = captured;
  for (const texts of [{ introduction: "x", pricing: "₦1" }, { pricing: "₦1" }, {}, { introduction: "" }, { introduction: "x".repeat(3001) }]) expect(await send(page.request, edit!.action, { ...edit!.body, expectedVersion: 5, texts })).toContain('"ok":false');
  expect(await send(page.request, edit!.action, { ...edit!.body, expectedVersion: 5, section: "pricing", texts: { pricing: "₦1" } })).toContain('"ok":false');
  expect(await send(page.request, confirm!.action, { ...confirm!.body, expectedVersion: 5, confirmed: true, term: { id: "price", value: { currency: "NGN", min_minor: 1, max_minor: 1 } } })).toContain("The recorded value has changed");
  // The generate address takes the section too, and refuses the app's own sections.
  for (const section of ["pricing", "timeline", "other", 5]) {
    const reply = await page.request.post(`/proposals/${made.id}/generate`, { data: JSON.stringify({ userId: owner.id, requestKey: randomUUID(), expectedVersion: 5, section }), headers: { origin: baseURL! } });
    expect(reply.status()).toBe(400);
  }
  await Promise.all(contexts.map(({ close }) => close()));
  expect((await versions(made.id)).length).toBe(5);
  expect(await callsFor(made.company)).toBe(0);
});

test("T134 a saved change is shown even if the page's own update never arrives", async ({ page, owner }) => {
  const made = await withText(owner);
  await page.goto(`/proposals/${made.id}`);
  await page.route(/[?&]saved=/, (route) => (route.request().headers()["rsc"] ? undefined : route.continue()));
  await button(page, "Confirm this price").click();
  await expect(saved(page, 3)).toBeVisible({ timeout: 45_000 });
  expect((await versions(made.id)).length).toBe(3);
});

test("T137 support in the call details turns a flag into a note, and removing it blocks again", async ({ page, owner }) => {
  const made = await withText(owner, { next_steps: "We guarantee two rounds of revisions." });
  const flags = page.getByRole("group", { name: "Statements to check" });
  const describeGoals = async (text: string) => {
    await page.goto(`/proposals/${made.id}/edit`);
    await page.getByLabel("Goals and objectives").fill(text);
    await button(page, "Save new version").click();
  };
  await page.goto(`/proposals/${made.id}`);
  await expect(flags).toContainText("Blocks submission.");

  await describeGoals("A guarantee matters to them.");
  await expect(saved(page, 3)).toBeVisible();
  await expect(flags).toContainText("Blocks submission.");

  await describeGoals("Koya guarantees two rounds of revisions.");
  await expect(saved(page, 4)).toBeVisible();
  await expect(flags).not.toContainText("Blocks submission.");
  await expect(flags).toContainText("a note only: the call details say the same");
  await expect(flags).toContainText("Goals and objectives: “Koya guarantees two rounds of revisions.”");
  await expect(button(page, /^Dismiss/)).toHaveCount(0);
  await expect(region(page, "Price and timeline").getByText("Not confirmed", { exact: true })).toHaveCount(2);
  await page.screenshot({ path: "docs/screenshots/supported-note.png", fullPage: true });

  await describeGoals("Fewer missed orders.");
  await expect(saved(page, 5)).toBeVisible();
  await expect(flags).toContainText("Blocks submission.");
});

test("the review controls fit a phone", async ({ page, owner }) => {
  const made = await withText(owner, { next_steps: "We guarantee it." });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/proposals/${made.id}`);
  await button(page, "Edit Proposed Solution").click();
  await expect(page.locator("#edit-recommended_approach")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "docs/screenshots/section-edit-phone.png", fullPage: true });
});

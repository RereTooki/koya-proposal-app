import { randomUUID } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { admin, intake } from "../integration/helpers";
import { expect, signIn, test, type Session } from "./fixtures";

// The generation address, tested through the real server with real sessions. There is no screen for it until step 3.2.

async function draft(user: Session, behaviour = "good") {
  const company = `Route ${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc("create_proposal", {
    p_actor_id: user.id, p_submission_key: randomUUID(), p_intake: { ...intake, company_name: company, client_needs_summary: `Orders are missed because staff copy them by hand. [[stub:${behaviour}]]` },
  });
  if (error) throw error;
  return { id: data[0].proposal_id as string, company };
}
const body = (user: Session, more: object = {}) => ({ userId: user.id, requestKey: randomUUID(), expectedVersion: 1, ...more });
const versionCount = async (id: string) => (await admin.from("proposal_versions").select("id").eq("proposal_id", id)).data!.length;
const runCount = async (id: string) => (await admin.from("generation_runs").select("id").eq("proposal_id", id)).data!.length;
const callsFor = async (company: string) =>
  ((await (await fetch("http://127.0.0.1:3101/calls")).json()) as { company: string }[]).filter((call) => call.company === company).length;
const post = (context: BrowserContext, id: string, data: unknown, headers: Record<string, string> = { origin: "http://localhost:3100" }) =>
  context.request.post(`/proposals/${id}/generate`, { data, headers, maxRedirects: 0 });

test("T126 refuses people and websites that may not generate, and calls Claude for none of them", async ({ browser, baseURL, seller, otherSeller, approver }) => {
  const made = await draft(seller);
  const open = async (who?: Session) => {
    const context = await browser.newContext({ baseURL });
    if (who) await context.addCookies(who.cookies);
    return context;
  };
  const [nobody, owner, other, reviewer] = [await open(), await open(seller), await open(otherSeller), await open(approver)];

  const signedOut = await post(nobody, made.id, body(seller));
  expect([signedOut.status(), (await signedOut.json()).code]).toEqual([401, "NOT_AUTHENTICATED"]);
  expect((await nobody.request.get(`/proposals/${made.id}/generate`, { maxRedirects: 0 })).status()).toBe(401);

  // The session decides who is asking, whatever the request says.
  expect((await post(other, made.id, body(otherSeller))).status()).toBe(404);
  expect((await post(other, made.id, body(seller))).status()).toBe(409);
  expect((await post(reviewer, made.id, body(approver))).status()).toBe(404);
  for (const stranger of [other, reviewer]) expect((await stranger.request.get(`/proposals/${made.id}/generate`)).status()).toBe(404);

  for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, {}, { origin: "http://localhost:3100", "sec-fetch-site": "cross-site" }] as Record<string, string>[]) {
    expect((await post(owner, made.id, body(seller), headers)).status(), JSON.stringify(headers)).toBe(403);
  }
  for (const bad of ["not json", {}, body(seller, { expectedVersion: 0 }), body(seller, { requestKey: "1" }), body(seller, { model: "claude-opus-5-6" }), body(seller, { requestKey: "x".repeat(5000) })]) {
    expect((await post(owner, made.id, bad)).status()).toBe(400);
  }
  expect((await post(owner, "not-an-id", body(seller))).status()).toBe(404);
  expect([await runCount(made.id), await versionCount(made.id), await callsFor(made.company)]).toEqual([0, 1, 0]);
});

test("T28 the same request sent three times from the page saves one version, and the reply holds no secrets", async ({ page, context, seller }) => {
  await context.addCookies(seller.cookies);
  const made = await draft(seller, "slow");
  await page.goto(`/proposals/${made.id}`);
  const replies = await page.evaluate(async ([url, data]) => Promise.all([1, 2, 3].map(async () => {
    const response = await fetch(url as string, { method: "POST", body: JSON.stringify(data) });
    return { status: response.status, text: await response.text(), cache: response.headers.get("cache-control") };
  })), [`/proposals/${made.id}/generate`, body(seller)] as const);
  expect(replies.filter((reply) => reply.status === 200)).toHaveLength(1);
  expect(replies.filter((reply) => reply.status === 202)).toHaveLength(2);
  for (const reply of replies) {
    expect(reply.cache).toBe("no-store");
    expect(reply.text).not.toMatch(/made-up-key|sb_secret|cost|tokens|request_key/);
  }
  expect([await versionCount(made.id), await runCount(made.id), await callsFor(made.company)]).toEqual([2, 1, 1]);
  await page.reload();
  await expect(page.getByText("Text generation started")).toBeVisible();
  await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
});

test("T29 closing the page during generation loses nothing, and reopening finds the result", async ({ context, seller }) => {
  await context.addCookies(seller.cookies);
  const made = await draft(seller, "slow");
  const address = `/proposals/${made.id}/generate`;
  const page = await context.newPage();
  await page.goto(`/proposals/${made.id}`);
  await page.evaluate(([url, data]) => { void fetch(url as string, { method: "POST", body: JSON.stringify(data) }); }, [address, body(seller)] as const);
  await expect.poll(() => callsFor(made.company)).toBe(1);
  await page.close();

  const status = async () => (await (await context.request.get(address)).json()).run;
  expect(await status()).toMatchObject({ status: "running", baseVersion: 1 });
  await expect.poll(async () => (await status()).status, { timeout: 20_000 }).toBe("succeeded");
  expect(await status()).toMatchObject({ resultVersion: 2 });
  expect(await versionCount(made.id)).toBe(2);
});

test("T21 T24 a failure answers with a clear message and changes nothing", async ({ context, seller }) => {
  await context.addCookies(seller.cookies);
  for (const [behaviour, message] of [["refused", "declined"], ["overloaded", "busy"]] as const) {
    const made = await draft(seller, behaviour);
    const reply = await post(context, made.id, body(seller));
    expect(reply.status()).toBe(502);
    expect((await reply.json()).message).toContain(message);
    expect(await versionCount(made.id)).toBe(1);
  }
});

test("T126 a session whose account was removed is refused", async ({ browser, baseURL }) => {
  const user = await signIn(browser, baseURL!, "gensignout", "salesperson");
  const made = await draft(user);
  const context = await browser.newContext({ baseURL });
  await context.addCookies(user.cookies);
  await admin.auth.admin.deleteUser(user.id, true);
  expect((await post(context, made.id, body(user))).status()).toBe(401);
  expect([await runCount(made.id), await callsFor(made.company)]).toEqual([0, 0]);
});

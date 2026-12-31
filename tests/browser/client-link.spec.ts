import { createHash } from "node:crypto";
import { createServer, request as forward } from "node:http";
import type { AddressInfo } from "node:net";
import { admin, submittedProposal, withDatabase } from "../integration/helpers";
import { test, expect } from "./fixtures";

// Client links in a real browser, with a recording server in front of the app. What it records is
// what a hosting provider's request log could hold.

const sha256 = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");

type Seen = { method: string; url: string; headers: string; body: string };
async function recorder(target: string) {
  const seen: Seen[] = [];
  const server = createServer((incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => {
      const body = Buffer.concat(chunks);
      seen.push({ method: incoming.method!, url: incoming.url!, headers: JSON.stringify(incoming.rawHeaders), body: body.toString() });
      const { hostname, port } = new URL(target);
      forward({ hostname, port, path: incoming.url, method: incoming.method, headers: incoming.headers }, (reply) => {
        seen.push({ method: "reply", url: "", headers: JSON.stringify(reply.rawHeaders), body: "" });
        outgoing.writeHead(reply.statusCode!, reply.headers);
        reply.pipe(outgoing);
      }).end(body);
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  return { seen, origin: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

test("T60, T95: a client link shows the approved PDF, and its token is only ever in a request body", async ({ browser, page: owned, context, seller, approver, baseURL }) => {
  test.setTimeout(90_000);
  const made = await submittedProposal(seller);
  const decided = await approver.client.rpc("decide_approval", { ...made.decision, p_decision: "approved", p_comment: null });
  if (decided.error) throw decided.error;
  await context.addCookies(seller.cookies);
  await owned.goto(`/proposals/${made.proposalId}`);
  await owned.getByRole("button", { name: "Create the final PDF of version 2" }).click();
  await expect(owned.getByRole("link", { name: "Download PDF" })).toBeVisible({ timeout: 30_000 });
  const { data: file } = await admin.from("exports").select("id, sha256").eq("version_id", made.versionId).single();
  const newLink = async () => {
    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const { error } = await admin.rpc("create_client_link", { p_actor_id: seller.id, p_export_id: file!.id, p_token_hash: sha256(token) });
    if (error) throw error;
    return token;
  };
  const [token, expired, revoked] = [await newLink(), await newLink(), await newLink()];
  await withDatabase((db) => db.query("update public.client_links set expires_at = now() - interval '1 second' where token_hash = $1", [sha256(expired)]));
  const { data: row } = await admin.from("client_links").select("id").eq("token_hash", sha256(revoked)).single();
  expect((await admin.rpc("revoke_client_link", { p_actor_id: seller.id, p_link_id: row!.id })).error).toBeNull();

  const front = await recorder(baseURL!);
  const client = await browser.newContext();
  try {
    const page = await client.newPage();
    const said: string[] = [];
    page.on("console", (entry) => said.push(entry.text()));
    page.on("pageerror", (error) => said.push(String(error)));
    const posted = page.waitForResponse((response) => response.request().method() === "POST");
    await page.goto(`${front.origin}/d/#${token}`);
    const response = await posted;
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("application/pdf");
    expect(sha256(await response.body())).toBe(file!.sha256);
    await expect(page.getByRole("status")).toContainText(".pdf");
    await expect(page.locator("iframe")).toBeVisible();
    // The address bar no longer shows the token, and the saved copy is the approved file.
    expect(page.url()).toBe(`${front.origin}/d`);
    const saved = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download PDF" }).click();
    const download = await saved;
    expect(download.suggestedFilename()).toMatch(/^Proposal - .* - v2\.pdf$/);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
    expect(sha256(Buffer.concat(chunks))).toBe(file!.sha256);
    // The browser's own viewer cannot be inspected, so its picture is kept to look at.
    await page.waitForTimeout(4000);
    await page.screenshot({ path: "test-results/client-link.png" });
    expect(said).toEqual([]);

    // The page itself passes no address on and is not kept.
    const shell = await client.request.get(`${front.origin}/d`);
    expect(shell.headers()).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer" });
    expect(shell.headers()["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers()).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer" });

    const wrong = (token[0] === "A" ? "B" : "A") + token.slice(1);
    for (const [bad, words] of [[expired, "expired or been withdrawn"], [revoked, "expired or been withdrawn"], [wrong, "not valid"], ["short", "not valid"], ["", "Open the full link"]]) {
      const other = await client.newPage();
      await other.goto(`${front.origin}/d/#${bad}`);
      await expect(other.getByRole("status")).toContainText(words!);
      await expect(other.locator("iframe")).toHaveCount(0);
      expect(other.url()).not.toContain("#");
      await other.close();
    }

    const secrets = [token, expired, revoked, wrong];
    const asked = front.seen.filter((entry) => entry.method !== "reply");
    expect(new Set(asked.map((entry) => entry.url).filter((url) => url !== "/favicon.ico"))).toEqual(new Set(["/d/", "/d", "/d/view.js"]));
    for (const entry of front.seen) for (const secret of secrets) expect(entry.url + entry.headers).not.toContain(secret);
    expect(asked.every((entry) => !/"referer"/i.test(entry.headers))).toBe(true);
    expect(asked.filter((entry) => entry.body.includes(token)).map(({ method, url }) => `${method} ${url}`)).toEqual(["POST /d"]);

    // Another site cannot use the link's address for the reader.
    const elsewhere = await client.request.post(`${front.origin}/d`, { data: { token }, headers: { origin: "https://elsewhere.test" } });
    expect(elsewhere.status()).toBe(403);
    // An old address, with the token in the path, is refused even though the token itself is good.
    const old = await client.request.get(`${front.origin}/d/${token}`, { maxRedirects: 0 });
    expect(old.status()).toBe(410);
    expect(old.headers()).toMatchObject({ "referrer-policy": "no-referrer", "cache-control": "no-store" });
    expect(await old.text()).not.toContain(token);
  } finally {
    await client.close();
    front.close();
  }
});

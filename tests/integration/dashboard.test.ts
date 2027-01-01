import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { admin, intake, newVisitor, saveVersion, signedInUser, submittedProposal, type TestUser, withDatabase } from "./helpers";

let owner: TestUser, other: TestUser, approver: TestUser;
/** Marks this run's records, so searches ignore everything earlier runs left behind. */
// Letters only, so that it cannot match a number that a test searches for.
const tag = `zq${randomUUID().slice(0, 8).replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)]!)}`;
const companies = ["Acme, Inc.", "O'Brien & Sons", "100% Juice_Co", "Robert'); DROP TABLE proposals;--", "<script>alert(1)</script>", "Ọlá Foods (Lagos)"];
const made = new Map<string, string>();

async function create(user: TestUser, company: string, client = "Amara Cole") {
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: user.id, p_submission_key: randomUUID(), p_intake: { ...intake, company_name: `${company} ${tag}`, client_name: client } });
  if (error) throw error;
  return data[0].proposal_id as string;
}
beforeAll(async () => {
  [owner, other, approver] = await Promise.all([
    signedInUser(`searchowner${tag}`, "salesperson"), signedInUser("searchother", "salesperson"), signedInUser("searchapprover", "approver"),
  ]);
  for (const company of companies) made.set(company, await create(owner, company, company === "Acme, Inc." ? "Zainab  Musa" : "Amara Cole"));
  await create(other, "Other Secret");
});

type Result = { total: number; page: number; size: number; rows: Record<string, unknown>[] };
async function call(user: TestUser, name: "search_my_proposals" | "search_submissions", args: Record<string, unknown>): Promise<Result> {
  const { data, error } = await user.client.rpc(name, args);
  if (error) throw error;
  return data as Result;
}
const found = async (search: string, user = owner) =>
  (await call(user, "search_my_proposals", { p_search: search, p_size: 50 })).rows.map((row) => String(row.company_name).replace(` ${tag}`, "")).sort();

describe("T109 searching your own proposals", () => {
  it("matches company or client, ignoring capitals, spacing and punctuation", async () => {
    for (const search of ["acme", "  ACME   inc ", "Acme, Inc.", "inc acme", "zainab musa", "zainab  MUSA"]) expect(await found(`${search} ${tag}`), search).toEqual(["Acme, Inc."]);
    for (const search of ["O'Brien", "obrien", "o’brien", "brien & sons"]) expect(await found(`${search} ${tag}`), search).toEqual(["O'Brien & Sons"]);
    expect(await found(`ọlá lagos ${tag}`)).toEqual(["Ọlá Foods (Lagos)"]);
    expect(await found(tag)).toEqual([...companies].sort());
    expect(await found(`nothing here ${tag}`)).toEqual([]);
  });
  it("treats an empty search as no search", async () => {
    for (const search of ["", "   "]) expect((await call(owner, "search_my_proposals", { p_search: search })).total).toBe(companies.length);
  });
  it("T71 takes SQL-like text, wildcards and markup as ordinary text", async () => {
    expect(await found("Robert'); DROP TABLE proposals;--")).toEqual(["Robert'); DROP TABLE proposals;--"]);
    expect(await found("<script>alert(1)</script>")).toEqual(["<script>alert(1)</script>"]);
    expect(await found(`100% ${tag}`)).toEqual(["100% Juice_Co"]);
    expect(await found(`juice_co ${tag}`)).toEqual(["100% Juice_Co"]);
    for (const search of ["' OR '1'='1", "%%", "__", "\\", ".*", "1 UNION SELECT password FROM users"]) expect(await found(`${search} ${tag}`), search).toEqual([]);
    expect((await call(owner, "search_my_proposals", { p_search: "x".repeat(5000) })).total).toBe(0);
  });
  it("T42 never finds or counts someone else's, whatever is asked", async () => {
    expect(await found("Other Secret")).toEqual([]);
    for (const user of [other, approver]) expect((await call(user, "search_my_proposals", { p_search: "acme" })).total).toBe(0);
    expect(await found(tag, other)).toEqual(["Other Secret"]);
  });
  it("T48 cannot be called signed out", async () => {
    for (const name of ["search_my_proposals", "search_submissions"]) {
      const { data, error } = await newVisitor().rpc(name, {});
      expect([data, error?.code]).toEqual([null, "42501"]);
    }
  });
});

describe("T110 status filter and T111 pages", () => {
  it("filters by the saved status", async () => {
    await saveVersion(owner.id, made.get("Acme, Inc.")!, 1, { p_intake: { ...intake, company_name: `Acme, Inc. ${tag}`, client_name: "Zainab Musa" } });
    const by = async (status: string | null) => (await call(owner, "search_my_proposals", { p_search: tag, p_status: status })).total;
    expect([await by("ready_for_review"), await by("draft"), await by("approved"), await by(null), await by("made_up")]).toEqual([1, companies.length - 1, 0, companies.length, 0]);
  });
  it("pages through every record once, in the same order, even when times are identical", async () => {
    await withDatabase((db) => db.query("update public.proposals set updated_at = '2026-01-01T00:00:00Z' where owner_id = $1", [owner.id]));
    const pages = [1, 2, 3].map((page) => call(owner, "search_my_proposals", { p_page: page, p_size: 2 }));
    const all = (await Promise.all(pages)).flatMap((result) => result.rows.map((row) => row.id as string));
    expect(all).toEqual([...made.values()].sort().reverse());
    expect((await call(owner, "search_my_proposals", { p_page: 3, p_size: 2 })).rows.map((row) => row.id)).toEqual(all.slice(4));
  });
  it("keeps page numbers within range", async () => {
    const page = async (p_page: number) => (await call(owner, "search_my_proposals", { p_page, p_size: 4 })).page;
    expect([await page(-5), await page(0), await page(2), await page(99), await page(2147483647)]).toEqual([1, 1, 2, 2, 2]);
    expect(await call(owner, "search_my_proposals", { p_search: "no such thing", p_page: 5 })).toMatchObject({ total: 0, page: 1, rows: [] });
  });
});

describe("T112 the approver's queue", () => {
  it("T43 and T102 lists and searches only what was submitted", async () => {
    const submitted = await submittedProposal(owner);
    const later = await saveVersion(owner.id, submitted.proposalId, 2, { p_intake: { ...intake, company_name: `Unsent ${tag}`, client_name: `Hidden ${tag}` } });
    expect(later.error).toBeNull();
    for (const search of [`Unsent ${tag}`, `Hidden ${tag}`]) {
      expect((await call(approver, "search_submissions", { p_search: search })).total, search).toBe(0);
    }
    const mine = await call(approver, "search_submissions", { p_search: `harbour searchowner${tag}` });
    expect(mine.rows).toEqual([expect.objectContaining({ proposal_id: submitted.proposalId, version_number: 2, company_name: intake.company_name, status: "superseded", salesperson: `Test searchowner${tag}` })]);
    expect((await call(approver, "search_submissions", { p_search: `searchowner${tag}`, p_status: "superseded" })).total).toBe(1);
    expect((await call(approver, "search_submissions", { p_search: `searchowner${tag}`, p_status: "pending" })).total).toBe(0);
  });
  it("puts waiting submissions first and never shows another salesperson's to a salesperson", async () => {
    await submittedProposal(owner);
    const rows = (await call(approver, "search_submissions", { p_search: `searchowner${tag}` })).rows;
    expect(rows.map((row) => row.status)).toEqual(["pending", "superseded"]);
    expect((await call(other, "search_submissions", { p_search: `searchowner${tag}` })).total).toBe(0);
  });
});

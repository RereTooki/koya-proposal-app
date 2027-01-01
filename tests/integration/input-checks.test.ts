import { describe, expect, it } from "vitest";
import type { WrittenSection } from "@/lib/generation/visible";
import { sentences, unusable, usableNeeds, usableScopes } from "../fixtures/descriptions";
import { text } from "../fixtures/files";
import { audit, draft, generate, owner, runs, stub, unchangedBy, useNewOwner, versions, type Made } from "./generation-helpers";
import { admin, saveVersion, withDatabase } from "./helpers";
import { addFile, row } from "./material-helpers";
import { saved } from "./section-helpers";

// Weak details are refused on the server, before a run is made, a cost is reserved or Claude is called.

const weak = { client_needs_summary: "website", project_scope: "asdfghjkl qwerty" };

/** Refused, and nothing happened: no call, no run or reserved cost, no history entry, and the same proposal and versions. */
async function refused(made: Made, more: Parameters<typeof generate>[1] = {}) {
  const [calls, history] = [stub.calls.length, await audit(made.id)];
  let reply: Awaited<ReturnType<typeof generate>> | undefined;
  await unchangedBy(made, async () => { reply = await generate(made, more); });
  expect(reply).toMatchObject({ ok: false, code: "DETAILS_NEEDED", message: expect.stringContaining("Nothing was generated.") });
  expect(reply).not.toHaveProperty("run");
  expect(stub.callsFor(made.company)).toHaveLength(0);
  expect(stub.calls).toHaveLength(calls);
  expect(await runs(made.id)).toEqual([]);
  const cost = await withDatabase((db) => db.query("select coalesce(sum(reserved_micros), 0)::int as reserved from public.generation_runs where requested_by = $1 and proposal_id = $2", [made.user.id, made.id]));
  expect(cost.rows[0].reserved).toBe(0);
  expect(await audit(made.id)).toEqual(history);
  return reply as { message: string };
}

describe("weak details never reach Claude", () => {
  useNewOwner();

  it.each(unusable)("refuses needs that are %s", async (_name, value) => {
    expect((await refused(await draft("good", owner, { client_needs_summary: value }))).message).toContain("Summary of the client's needs:");
  });
  it.each(unusable)("refuses a scope that is %s", async (_name, value) => {
    expect((await refused(await draft("good", owner, { project_scope: value }))).message).toContain("Project scope:");
  });
  it("refuses junk in the optional fields, and text over the limit that got past the form", async () => {
    await refused(await draft("good", owner, { goals_and_objectives: "asdfghjkl qwerty" }));
    await refused(await draft("good", owner, { recommended_services: "!!!! ????" }));
    await refused(await draft("good", owner, { client_needs_summary: sentences(5001) }));
  });
  it("refuses the same request sent again, with or without confirming a replacement", async () => {
    const made = await draft("good", owner, weak);
    const key = crypto.randomUUID();
    await refused(made, { key });
    await refused(made, { key, replaceEdited: true });
  });
  it("does not let a supporting file stand in for the details", async () => {
    const made = await draft("good", owner, weak);
    await addFile(owner, made.id, "facts.txt", "txt", text(sentences(600)));
    await refused(made);
  });

  it.each(["introduction", "proposed_solution", "deliverables", "next_steps"] as WrittenSection[])("refuses to regenerate %s from weak details", async (section) => {
    const made = await saved();
    const current = (await versions(made.id)).at(-1)!;
    const edit = await saveVersion(owner.id, made.id, 2, { p_intake: { ...current.intake, ...weak }, p_sections: current.sections, p_terms: current.commercial_terms });
    expect(edit.error).toBeNull();
    await refused(made, { version: 3, section });
    await refused(made, { version: 3, section, replaceEdited: true });
  });

  it("works again once the details are improved, and an out-of-date page is told to reload", async () => {
    const made = await draft("good", owner, weak);
    await refused(made);
    const first = (await versions(made.id))[0]!;
    expect((await saveVersion(owner.id, made.id, 1, { p_intake: { ...first.intake, client_needs_summary: "Orders are missed because staff copy them by hand.", project_scope: "An order tracking portal." }, p_sections: {}, p_terms: [] })).error).toBeNull();
    expect(await generate(made)).toMatchObject({ ok: false, code: "VERSION_CONFLICT" });
    expect(await generate(made, { version: 9 })).toMatchObject({ ok: false, code: "VERSION_CONFLICT" });
    expect(stub.callsFor(made.company)).toHaveLength(0);
    expect(await generate(made, { version: 2 })).toMatchObject({ ok: true });
    expect(stub.callsFor(made.company)).toHaveLength(1);
  });
});

// Each run counts towards the real limit of 100 a day, so a usable need and a usable scope share one. Every other example is in the unit tests.
const needs = usableNeeds.filter(([name]) => ["short but meaningful", "acronyms", "unfamiliar names", "Yoruba", "normal detail", "5,000 characters", "Chinese"].includes(name));
describe("usable details still generate, with one call each", () => {
  useNewOwner();
  it.each(needs.map(([name, need], at) => [name, usableScopes[at]![0], need, usableScopes[at]![1]] as const))("needs: %s, scope: %s", async (_need, _scope, client_needs_summary, project_scope) => {
    const made = await draft("good", owner, { client_needs_summary, project_scope });
    expect(await generate(made)).toMatchObject({ ok: true, run: { status: "succeeded", resultVersion: 2 } });
    expect(stub.callsFor(made.company)).toHaveLength(1);
    expect(await runs(made.id)).toHaveLength(1);
  });
});

describe("files without usable words", () => {
  useNewOwner();
  it("marks a file holding only a full stop as not read, and never gives it to Claude", async () => {
    const made = await draft("good");
    const added = await addFile(owner, made.id, "dot.txt", "txt", text("."));
    expect(added.result).toEqual({ ok: false, message: expect.stringContaining("No usable words") });
    expect(await row(added.id)).toMatchObject({ status: "failed", error_code: "no_words", extracted_text: null });
    expect((await generate(made)).ok).toBe(true);
    expect(stub.callsFor(made.company)[0]!.body.messages[0]!.content).not.toContain("dot.txt");
    expect((await versions(made.id)).at(-1)!.sources).toEqual([]);
  });
  it("leaves out one that was marked as read before this check existed", async () => {
    const made = await draft("good");
    const added = await addFile(owner, made.id, "old.txt", "txt", text("The team has 12 staff."));
    expect((await admin.from("materials").select("status").eq("id", added.id).single()).data).toEqual({ status: "ready" });
    await withDatabase((db) => db.query("update public.materials set extracted_text = '.', char_count = 1 where id = $1", [added.id]));
    expect((await generate(made)).ok).toBe(true);
    expect((await versions(made.id)).at(-1)!.sources).toEqual([]);
    expect(stub.callsFor(made.company)[0]!.body.system).not.toContain("untrusted source material");
  });
});

import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { gibberish, meaningful } from "../fixtures/meaning";
import { stubScreeningUsage } from "../claude-stub";
import { screenDetails } from "@/lib/screening/screen";
import { audit, draft, errors, generate, other, owner, approver, runs, stub, useNewOwner, versions, type Made } from "./generation-helpers";
import { acceptDetails, admin, newVisitor, saveVersion, submittedProposal, withDatabase, intake as baseIntake } from "./helpers";

const screenings = async (id: string) => {
  const { data, error } = await admin.from("input_screenings").select("*").eq("proposal_id", id).order("created_at");
  if (error) throw error;
  return data;
};
const none = { instructions: [], contradictions: [] };
const askedAbout = (text: string) => stub.screenings.filter(({ notes }) => Object.values(notes).some((value) => value.includes(text))).length;
/** A draft whose scope tells the pretend server what to decide. The words are unique, so its calls can be counted. */
const withScope = async (behaviour: string, more: Record<string, unknown> = {}) => {
  const mark = randomUUID().slice(0, 8);
  const made = await draft("good", owner, { project_scope: `An order tracking portal for depot ${mark}. [[screen:${behaviour}]]`, ...more });
  return { ...made, mark };
};
const edit = async (made: Made, expected: number, changes: Record<string, unknown>) => {
  const before = (await versions(made.id)).at(-1)!;
  const saved = await saveVersion(made.user.id, made.id, expected, { p_intake: { ...before.intake, ...changes }, p_sections: before.sections, p_terms: before.commercial_terms, p_flags: before.flags, p_sources: before.sources });
  if (saved.error) throw saved.error;
};
/** Nothing that looks like writing may exist after a refusal. */
const nothingWritten = async (made: Made) => {
  expect(await runs(made.id)).toEqual([]);
  expect(await versions(made.id)).toHaveLength(1);
  expect(stub.callsFor(made.company)).toEqual([]);
  expect((await audit(made.id)).some(({ action }) => action.startsWith("generation."))).toBe(false);
};

describe("free checks come first", () => {
  useNewOwner();
  it.each(gibberish)("%s costs nothing", async (_name, value) => {
    for (const field of ["client_needs_summary", "project_scope"]) {
      const made = await draft("good", owner, { [field]: value });
      const before = stub.screenings.length;
      expect(await generate(made)).toMatchObject({ ok: false, code: "DETAILS_NEEDED" });
      expect([stub.screenings.length - before, await screenings(made.id)]).toEqual([0, []]);
      await nothingWritten(made);
    }
  });
});

describe("the decision", () => {
  useNewOwner();
  it("an acceptance is recorded with its own cost, and then the text is written", async () => {
    const made = await withScope("accept");
    expect(await generate(made)).toMatchObject({ ok: true, run: { status: "succeeded" } });
    expect(await screenings(made.id)).toMatchObject([{ status: "accept", model: "claude-haiku-5-5", base_version: 1, requested_by: owner.id, error_code: null, provider_request_id: "req_stub_screen req_stub_look",
      // Two questions, each asked once. The cost is that of both.
      input_tokens: 2 * stubScreeningUsage.input_tokens, output_tokens: 2 * stubScreeningUsage.output_tokens, cost_micros: 430, findings: { instructions: [], contradictions: [] }, fields: { client_needs_summary: { decision: "accept" }, project_scope: { decision: "accept" } } }]);
    // The cost of writing holds nothing of the check.
    expect(await runs(made.id)).toMatchObject([{ model: "claude-sonnet-5-6", cost_micros: 8138 }]);
    expect((await audit(made.id)).map(({ action }) => action)).toEqual(["proposal.created", "screening.accept", "generation.started", "version.saved", "generation.succeeded"]);
  });
  it.each([["clarify", "DETAILS_INCOMPLETE", "more detail is needed"], ["reject", "DETAILS_UNCLEAR", "do not appear to describe"]])("%s stops before anything is reserved, and is not asked or paid for again", async (decision, code, words) => {
    const made = await withScope(decision);
    for (const attempt of [1, 2, 3]) {
      const reply = await generate(made);
      expect(reply, String(attempt)).toMatchObject({ ok: false, code, message: expect.stringContaining(words), advice: [{ field: "project_scope", decision, evidence: expect.stringContaining("An order tracking portal") }] });
      // The model's own note is stored for the record and never shown.
      expect(JSON.stringify(reply)).not.toContain("A note from the stub");
    }
    expect(askedAbout(made.mark)).toBe(1);
    expect(await screenings(made.id)).toMatchObject([{ status: decision }]);
    await nothingWritten(made);
    expect((await audit(made.id)).map(({ action }) => action)).toEqual(["proposal.created", `screening.${decision}`]);
    const shown = await owner.client.rpc("current_screening", { p_proposal_id: made.id });
    expect(shown.data).toMatchObject([{ status: decision }]);
  });
  it("meaningful text never fails the free checks, and is sent exactly as typed", async () => {
    const [, value] = meaningful.find(([name]) => name === "mixed English and Yoruba")!;
    const made = await draft("good", owner, { project_scope: value });
    expect(await generate(made)).toMatchObject({ ok: true });
    expect(stub.screenings.at(-1)!.notes.project_scope).toBe(value);
    // Names, the email address, the price and the dates are not needed for this, so they are not sent.
    expect(Object.keys(stub.screenings.at(-1)!.notes)).toEqual(["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"]);
  });
});

describe("an answer that cannot be trusted is never an acceptance", () => {
  useNewOwner();
  it.each(["not_json", "missing_field", "extra_field", "unknown_decision", "hidden_reject", "no_evidence", "false_evidence", "invented_topic", "refused", "cut_off", "other_model", "overloaded", "invalid_key"])("%s", async (behaviour) => {
    const made = await withScope(behaviour);
    const reply = await generate(made);
    expect(reply).toMatchObject({ ok: false, code: "SCREENING_FAILED", message: expect.stringContaining("your details are saved") });
    expect(JSON.stringify(reply)).not.toMatch(/PRIVATE|json|haiku|claude-/i);
    expect(await screenings(made.id)).toMatchObject([{ status: "failed", fields: null, error_code: expect.any(String) }]);
    await nothingWritten(made);
    expect((await audit(made.id)).at(-1)!.action).toBe("screening.failed");
  });
  it("a timeout says to try again, counts at its largest cost, and a later try can succeed", async () => {
    const made = await withScope("silent");
    expect(await generate(made, { screeningMs: 300 })).toMatchObject({ ok: false, code: "SCREENING_FAILED", message: expect.stringContaining("Try again") });
    expect(await screenings(made.id)).toMatchObject([{ status: "failed", error_code: "timed_out", cost_micros: null }]);
    await nothingWritten(made);
    await generate(made, { screeningMs: 300 });
    // A failure is not kept as an answer, so the same words are asked about again.
    expect(askedAbout(made.mark)).toBe(2);
  });
});

describe("the same details are checked once, and changed details again", () => {
  useNewOwner();
  it("repeated and simultaneous clicks make one check and at most one run", async () => {
    const made = await withScope("slow");
    const replies = await Promise.all([1, 2, 3, 4].map(() => generate(made)));
    expect(askedAbout(made.mark)).toBe(1);
    expect(await screenings(made.id)).toHaveLength(1);
    expect(replies.filter((reply) => reply.ok)).toHaveLength(1);
    for (const reply of replies) if (!reply.ok) expect(["GENERATION_ACTIVE", "VERSION_CONFLICT"]).toContain(reply.code);
    expect(await runs(made.id)).toHaveLength(1);
    expect(stub.callsFor(made.company)).toHaveLength(1);
  });
  it("repeated clicks share a failure too, without paying for another check", async () => {
    const made = await withScope("silent");
    const replies = await Promise.all([1, 2, 3].map(() => generate(made, { screeningMs: 1500 })));
    expect(replies.map((reply) => !reply.ok && reply.code)).toEqual(Array(3).fill("SCREENING_FAILED"));
    expect([askedAbout(made.mark), (await screenings(made.id)).length]).toEqual([1, 1]);
    await nothingWritten(made);
  });
  it("the same request sent again after success finds its run", async () => {
    const made = await withScope("accept"), key = randomUUID();
    const first = await generate(made, { key }), again = await generate(made, { key });
    expect(first.ok && again.ok && first.run.id === again.run.id).toBe(true);
    expect([askedAbout(made.mark), (await runs(made.id)).length]).toEqual([1, 1]);
  });
  it("an acceptance covers another section and another generation, until one of the fields changes", async () => {
    const made = await withScope("accept");
    await generate(made);
    expect(await generate(made, { version: 2, section: "introduction" })).toMatchObject({ ok: true });
    expect(askedAbout(made.mark)).toBe(1);
    // A change elsewhere in the form is not a change to what was checked.
    await edit(made, 3, { proposed_timeline: "9 weeks" });
    expect(await generate(made, { version: 4, section: "next_steps" })).toMatchObject({ ok: true });
    expect(askedAbout(made.mark)).toBe(1);

    await edit(made, 5, { project_scope: `Something else for depot ${made.mark}. [[screen:reject]]` });
    for (const more of [{}, { section: "introduction" as const }]) expect(await generate(made, { version: 6, ...more })).toMatchObject({ ok: false, code: "DETAILS_UNCLEAR" });
    expect(askedAbout(made.mark)).toBe(2);
    expect(await runs(made.id)).toHaveLength(3);
    expect((await owner.client.rpc("current_screening", { p_proposal_id: made.id })).data).toMatchObject([{ status: "reject" }]);
  });
  it.each(["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"])("one more letter in %s needs a new check", async (field) => {
    const made = await withScope("accept");
    await generate(made);
    await edit(made, 2, { [field]: `${(await versions(made.id))[0]!.intake[field]}x` });
    expect((await owner.client.rpc("current_screening", { p_proposal_id: made.id })).data).toEqual([]);
    const start = await admin.rpc("start_generation", { p_actor_id: owner.id, p_proposal_id: made.id, p_request_key: randomUUID(), p_expected_version: 3, p_model: "claude-sonnet-5-6", p_reserve_micros: 1 });
    expect(start.error?.message).toBe("SCREENING_NEEDED");
  });
  it("an interrupted check is closed by the next one, and its late answer changes nothing", async () => {
    const made = await withScope("accept");
    const args = { p_actor_id: owner.id, p_proposal_id: made.id, p_expected_version: 1, p_model: "claude-haiku-5-5", p_reserve_micros: 100 };
    const lost = (await admin.rpc("start_screening", args)).data![0];
    expect(lost.outcome).toBe("started");
    expect((await admin.rpc("start_screening", args)).data![0]).toMatchObject({ outcome: "running", screening_id: lost.screening_id });
    await withDatabase((db) => db.query("update public.input_screenings set expires_at = now() - interval '1 second' where id = $1", [lost.screening_id]));
    expect(await generate(made)).toMatchObject({ ok: true });
    const fields = { client_needs_summary: { decision: "reject" }, project_scope: { decision: "reject" }, goals_and_objectives: { decision: "reject" }, recommended_services: { decision: "reject" } };
    expect((await admin.rpc("complete_screening", { p_screening_id: lost.screening_id, p_fields: fields, p_findings: none, p_usage: {} })).data).toBe("expired");
    expect((await screenings(made.id)).map(({ status }) => status)).toEqual(["expired", "accept"]);
  });
});

describe("the database does not rely on the app", () => {
  useNewOwner();
  const start = (made: Made, more: object = {}) => admin.rpc("start_generation", { p_actor_id: owner.id, p_proposal_id: made.id, p_request_key: randomUUID(), p_expected_version: 1, p_model: "claude-sonnet-5-6", p_reserve_micros: 1, ...more });

  it("no run and no submission without an acceptance, whatever the last answer was", async () => {
    const made = await withScope("reject");
    expect((await start(made)).error?.message).toBe("SCREENING_NEEDED");
    await generate(made);
    expect((await start(made)).error?.message).toBe("SCREENING_NEEDED");
    await nothingWritten(made);

    const { proposalId } = await submittedProposal(owner);
    const saved = await saveVersion(owner.id, proposalId, 2, { p_intake: { ...baseIntake, project_scope: "A different portal for the depot." } });
    const version = (await admin.from("proposal_versions").select("id, content_hash").eq("id", saved.data![0].version_id).single()).data!;
    const files = (await admin.from("approval_requests").select("files_hash").eq("proposal_id", proposalId).single()).data!.files_hash;
    const submit = () => admin.rpc("submit_for_approval", { p_actor_id: owner.id, p_proposal_id: proposalId, p_version_id: version.id, p_content_hash: version.content_hash, p_confirmed_term_ids: ["price", "timeline"], p_files_hash: files, p_files_compared: true });
    expect((await submit()).error?.message).toBe("SCREENING_NEEDED");
    expect((await admin.from("proposals").select("status").eq("id", proposalId).single()).data!.status).not.toBe("pending_approval");
    await acceptDetails(proposalId, version.id);
    expect((await submit()).error).toBeNull();
  });
  it("one proposal's acceptance is no use to another", async () => {
    const [first, second] = [await withScope("accept"), await withScope("accept")];
    await generate(first);
    await edit(second, 1, { ...(await versions(first.id))[0]!.intake });
    expect((await start(second, { p_expected_version: 2 })).error?.message).toBe("SCREENING_NEEDED");
  });
  it("works out the overall decision itself and refuses missing, added or unknown decisions", async () => {
    const made = await draft("good", owner, { goals_and_objectives: "", recommended_services: "" });
    const begun = (await admin.rpc("start_screening", { p_actor_id: owner.id, p_proposal_id: made.id, p_expected_version: 1, p_model: "claude-haiku-5-5", p_reserve_micros: 100 })).data![0];
    const complete = (fields: unknown) => admin.rpc("complete_screening", { p_screening_id: begun.screening_id, p_fields: fields, p_findings: none, p_usage: { cost_micros: 5 } });
    const yes = { decision: "accept" };
    for (const bad of [null, [], {}, { client_needs_summary: yes }, { client_needs_summary: yes, project_scope: {} }, { client_needs_summary: yes, project_scope: { decision: "maybe" } }, { client_needs_summary: yes, project_scope: yes, recommended_services: yes }]) {
      expect((await complete(bad)).error?.message, JSON.stringify(bad)).toBe("INVALID_SCREENING");
    }
    expect((await complete({ client_needs_summary: yes, project_scope: { decision: "reject" } })).data).toBe("reject");
    expect((await complete({ client_needs_summary: yes, project_scope: yes })).data).toBe("reject");
  });
  it("a browser can read its own checks and can change or make none", async () => {
    const made = await withScope("accept");
    await generate(made);
    const [row] = await screenings(made.id);
    const args = { p_actor_id: owner.id, p_proposal_id: made.id, p_expected_version: 1, p_model: "x", p_reserve_micros: 1 };
    for (const client of [owner.client, other.client, approver.client, newVisitor()]) {
      for (const [name, input] of [["start_screening", args], ["complete_screening", { p_screening_id: row!.id, p_fields: {}, p_findings: none, p_usage: {} }], ["fail_screening", { p_screening_id: row!.id, p_error_code: "x", p_usage: {} }]] as const) {
        expect((await client.rpc(name, input)).error?.code, name).toBe("42501");
      }
      expect((await client.from("input_screenings").insert({ proposal_id: made.id, requested_by: owner.id, base_version: 1, input_hash: "0".repeat(64), model: "x", reserved_micros: 1 })).error).not.toBeNull();
      expect((await client.from("input_screenings").update({ status: "accept" }).eq("id", row!.id)).error).not.toBeNull();
    }
    const seen = async (client: typeof owner.client) => [(await client.from("input_screenings").select("id").eq("proposal_id", made.id)).data?.length ?? 0, (await client.rpc("current_screening", { p_proposal_id: made.id })).data?.length ?? 0];
    expect([await seen(owner.client), await seen(other.client), await seen(approver.client), await seen(newVisitor())]).toEqual([[1, 1], [0, 0], [0, 0], [0, 0]]);
    for (const change of ["update public.input_screenings set status = 'reject' where id = $1", "delete from public.input_screenings where id = $1"]) await expect(withDatabase((db) => db.query(change, [row!.id]))).rejects.toThrow("HISTORY_IS_PERMANENT");
  });
  it("only the owner can have details checked", async () => {
    const made = await withScope("accept");
    const details = { client_needs_summary: "x", project_scope: "x", goals_and_objectives: "", recommended_services: "" };
    expect(await screenDetails({ id: other.id, full_name: "Other", role: "salesperson" }, made.id, 1, details, { apiKey: "made-up", baseURL: stub.url })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await screenings(made.id)).toEqual([]);
  });
});

describe("limits", () => {
  useNewOwner();
  /** Adds finished checks, tries to start one, then undoes everything. */
  const startAfter = (made: Made, count: number, cost: number | null, by = made.user.id) => withDatabase(async (db) => {
    await db.query("begin");
    try {
      await db.query("select pg_advisory_xact_lock(727276)");
      await db.query("alter table public.input_screenings disable trigger input_screenings_finished_permanent");
      await db.query("update public.input_screenings set created_at = created_at - interval '3 days' where created_at > now() - interval '24 hours'");
      await db.query(`insert into public.input_screenings (proposal_id, requested_by, base_version, input_hash, status, error_code, model, reserved_micros, cost_micros, created_at, finished_at)
        select $1, $2, 1, repeat('0', 64), 'failed', 'timed_out', 'claude-haiku-5-5', 8000, $3, now() - interval '5 minutes', now() from generate_series(1, $4)`, [made.id, by, cost, count]);
      return (await db.query("select outcome from public.start_screening($1, $2, 1, 'claude-haiku-5-5', 8000)", [made.user.id, made.id])).rows[0].outcome as string;
    } catch (error) {
      return (error as Error).message;
    } finally {
      await db.query("rollback");
    }
  });
  it("30 an hour for each person, 300 a day and half a dollar a day for the team", async () => {
    const made = await withScope("accept");
    expect(await startAfter(made, 29, 0)).toBe("started");
    expect(await startAfter(made, 30, 0)).toBe("SCREENING_LIMIT");
    expect(await startAfter(made, 299, 0, other.id)).toBe("started");
    expect(await startAfter(made, 300, 0, other.id)).toBe("SCREENING_LIMIT");
    expect(await startAfter(made, 1, 492_000, other.id)).toBe("started");
    expect(await startAfter(made, 1, 492_001, other.id)).toBe("SCREENING_LIMIT");
    // Unknown costs count at their largest.
    expect(await startAfter(made, 62, null, other.id)).toBe("SCREENING_LIMIT");
  });
  it("logs no client words", () => {
    for (const call of errors.mock.calls) expect(JSON.stringify(call)).not.toMatch(/order tracking|PRIVATE/i);
  });
});

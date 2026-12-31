import { describe, expect, it } from "vitest";
import { failureMessages } from "@/lib/generation/failures";
import { goodText } from "../claude-stub";
import { audit, draft, errors, generate, owner, proposal, runs, stub, unchangedBy, useNewOwner, versions } from "./generation-helpers";
import { admin, saveVersion, signedInUser } from "./helpers";

describe("a successful generation", () => {
  useNewOwner();

  it("[Simulated T01] saves one new version, one run and one success entry, with exact price and timeline", async () => {
    const made = await draft("good", owner, { proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "INTERNAL" } });
    const [first] = await versions(made.id);
    const reply = await generate(made);
    expect(reply).toMatchObject({ ok: true, run: { status: "succeeded", resultVersion: 2 } });

    const [original, saved, ...rest] = await versions(made.id);
    expect(rest).toEqual([]);
    expect(original).toEqual(first);
    expect(saved).toMatchObject({ change_kind: "generation", intake: first.intake, flags: [], sections: { ...goodText, timeline: "Proposed timeline: 8 weeks", pricing: "Proposed price: ₦5,000,000 (NGN)" } });
    expect(saved.commercial_terms).toEqual([
      { id: "price", type: "price", status: "unresolved", value: { currency: "NGN", min_minor: 500000000, max_minor: 500000000 } },
      { id: "timeline", type: "duration", status: "unresolved", value: { text: "8 weeks" } },
    ]);
    // Generating never makes a proposal ready, submitted or approved.
    expect((await proposal(made.id)).status).toBe("needs_clarification");
    expect((await admin.from("approval_requests").select("id").eq("proposal_id", made.id)).data).toEqual([]);

    const [run] = await runs(made.id);
    expect(run).toMatchObject({ kind: "full", target_section: null, base_version: 1, attempts: 1, measured_attempts: 1, model: "claude-sonnet-5-6", provider_request_id: "req_stub_ok", input_tokens: 1234, output_tokens: 567, cost_micros: 8138, error_code: null, result_version_id: saved.id });
    expect(Date.parse(run.expires_at) - Date.parse(run.created_at)).toBe(330_000);
    expect(Object.keys(run.section_hashes)).toHaveLength(7);
    expect((await audit(made.id)).map((item) => item.action)).toEqual(["proposal.created", "generation.started", "version.saved", "generation.succeeded"]);
    expect(JSON.stringify(stub.callsFor(made.company)[0]!.body)).not.toMatch(/INTERNAL|8 weeks|500000000|5,000,000/);
  });

  it("[Simulated T02] works with only the four required details and reports the rest as gaps", async () => {
    const made = await draft("good", owner, { client_email: "", date_of_call: "", goals_and_objectives: "", recommended_services: "", proposed_timeline: "", estimated_pricing: { type: null, currency: null, min_minor: null, max_minor: null, note: "" } });
    const reply = await generate(made);
    expect(reply).toMatchObject({ ok: true, gaps: ["Client email", "Date of call", "Goals and objectives", "Recommended services", "Proposed timeline", "Price"] });
    const saved = (await versions(made.id))[1];
    expect(saved.sections).toMatchObject({ timeline: "To be confirmed.", pricing: "To be confirmed." });
    const submit = await owner.client.rpc("submit_for_approval", { p_proposal_id: made.id, p_version_id: saved.id, p_confirmed_term_ids: [] });
    expect(submit.error?.message).toBe("NOT_READY");
    expect(submit.error?.details).toContain("NO_CONFIRMED_PRICE");
  });

  it("refuses to start without the needs summary and scope", async () => {
    const made = await draft("good", owner, { client_needs_summary: " ", project_scope: "" });
    expect(await generate(made)).toMatchObject({ ok: false, code: "DETAILS_NEEDED" });
    expect([await runs(made.id), stub.callsFor(made.company)]).toEqual([[], []]);
  });

  it("asks before replacing text edited by hand, but not text it wrote itself", async () => {
    const made = await draft("good");
    await generate(made);
    expect(await generate(made, { version: 2 })).toMatchObject({ ok: true, run: { resultVersion: 3 } });
    const current = (await versions(made.id))[2];
    await saveVersion(owner.id, made.id, 3, { p_intake: current.intake, p_sections: { ...current.sections, introduction: "My own words." }, p_terms: [] });
    await unchangedBy(made, async () => expect(await generate(made, { version: 4 })).toMatchObject({ ok: false, code: "CONFIRM_REPLACE" }));
    expect(await generate(made, { version: 4, replaceEdited: true })).toMatchObject({ ok: true, run: { resultVersion: 5 } });
    expect((await versions(made.id))[3].sections.introduction).toBe("My own words.");
  });
});

describe("failures leave the proposal unchanged", () => {
  useNewOwner();

  it.each([
    ["T20", "invalid_key", "invalid_key", 1, 0], ["T21", "rate_limited", "rate_limited", 2, 0], ["T21", "rate_limited_long", "rate_limited", 1, 0],
    ["T21", "server_error", "provider_error", 2, null], ["T21", "spending_tier", "spending_limit", 1, 0],
    ["T23", "missing_part", "wrong_structure", 1, 8138], ["T23", "extra_part", "wrong_structure", 1, 8138], ["T23", "not_json", "wrong_structure", 1, 8138], ["T23", "dropped", "connection_failed", 2, null],
    ["T24", "refused", "refused", 1, 8138], ["T24", "cut_off", "cut_off", 1, 8138], ["T24", "schema_failed", "wrong_structure", 1, 8138],
  ] as const)("%s %s: recorded as %s after %i call(s), cost %s", async (_test, behaviour, code, calls, cost) => {
    const user = await signedInUser("genfail", "salesperson");
    const made = await draft(behaviour, user);
    errors.mockClear();
    await unchangedBy(made, async () => expect(await generate(made)).toMatchObject({ ok: false, code: "failed", message: failureMessages[code], run: { status: "failed" } }));
    expect(stub.callsFor(made.company)).toHaveLength(calls);
    expect(await runs(made.id)).toMatchObject([{ status: "failed", error_code: code, attempts: calls, measured_attempts: cost === null ? 0 : calls, cost_micros: cost, result_version_id: null }]);
    expect((await audit(made.id)).at(-1)).toMatchObject({ action: "generation.failed", details: { reason: code } });
    // Logs and records must not hold the key, the provider's words or client details.
    expect(JSON.stringify([errors.mock.calls, await runs(made.id), await audit(made.id)])).not.toMatch(new RegExp(`PRIVATE|made-up-key|Orders are missed|${made.company}`));
  });

  it("T22 stops at the time limit without retrying, and records the cost as unknown, not zero", async () => {
    const made = await draft("silent");
    await unchangedBy(made, async () => expect(await generate(made, { budgetMs: 500 })).toMatchObject({ ok: false, message: failureMessages.timed_out }));
    expect(await runs(made.id)).toMatchObject([{ status: "failed", error_code: "timed_out", attempts: 1, measured_attempts: 0, cost_micros: null, input_tokens: null }]);
    expect(stub.callsFor(made.company)).toHaveLength(1);
  });

  it("T21 retries once and succeeds, counting only what is known", async () => {
    const [limited, broken] = [await draft("rate_limited_once"), await draft("server_error_once")];
    expect(await generate(limited)).toMatchObject({ ok: true, run: { status: "succeeded" } });
    expect(await generate(broken)).toMatchObject({ ok: true, run: { status: "succeeded" } });
    expect(await runs(limited.id)).toMatchObject([{ attempts: 2, measured_attempts: 2, cost_micros: 8138 }]);
    expect(await runs(broken.id)).toMatchObject([{ attempts: 2, measured_attempts: 1, cost_micros: 8138 }]);
  });

  it("T21 does not retry when too little time is left", async () => {
    const made = await draft("rate_limited");
    expect(await generate(made, { budgetMs: 30_000 })).toMatchObject({ ok: false });
    expect(stub.callsFor(made.company)).toHaveLength(1);
  });

  it("T20 a missing key starts nothing, and only the setting's name is logged", async () => {
    const made = await draft("good");
    const key = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "";
    errors.mockClear();
    try {
      expect(await generate(made, { claude: undefined })).toMatchObject({ ok: false, code: "not_configured", message: failureMessages.not_configured });
    } finally {
      process.env.ANTHROPIC_API_KEY = key;
    }
    expect(errors).toHaveBeenCalledWith("Missing or invalid environment variables: ANTHROPIC_API_KEY");
    expect(await runs(made.id)).toEqual([]);
  });
});


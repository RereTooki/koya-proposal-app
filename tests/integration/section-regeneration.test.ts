import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { goodText } from "../claude-stub";
import { audit, draft, forceExpiry, generate, owner, runs, stub, unchangedBy, useNewOwner, versions } from "./generation-helpers";
import { admin } from "./helpers";
import { complete, dismiss, edit, hashes, latest, target, without, written } from "./section-helpers";

// Phase 3.3: writing one section again, with a pretend Claude server and the real database.

describe("T04 (simulated) and T129 regenerating one section", () => {
  useNewOwner();
  it.each([["introduction", ["introduction"]], ["proposed_solution", ["project_scope", "recommended_approach"]], ["deliverables", ["deliverables"]], ["next_steps", ["next_steps"]]] as const)(
    "%s changes, and the hash of every other section is identical", async (section, parts) => {
      const made = await written();
      const result = await generate(made, { version: 2, section });
      expect(result).toMatchObject({ ok: true, run: { status: "succeeded", section, resultVersion: 3 } });
      const [, before, after] = await versions(made.id);
      expect(after.change_kind).toBe("regeneration");
      expect(without(hashes(after.sections), ...parts)).toEqual(without(hashes(before.sections), ...parts));
      for (const part of parts) expect(after.sections[part]).not.toBe(before.sections[part]);
      expect([after.intake, after.commercial_terms]).toEqual([before.intake, before.commercial_terms]);
      // The run keeps both sets of fingerprints, made by the database.
      const run = (await runs(made.id)).at(-1)!;
      expect(run).toMatchObject({ kind: "section", target_section: section, base_section_hashes: hashes(before.sections), section_hashes: hashes(after.sections) });
      expect((await audit(made.id)).filter((item) => item.action === "generation.succeeded").at(-1)!.details).toMatchObject({ section });
      expect(stub.callsFor(made.company).at(-1)!.parts).toEqual(parts);
      expect(JSON.stringify(stub.callsFor(made.company).at(-1)!.body)).not.toMatch(/INTERNAL-NOTE|8 weeks|500000000/);
    });

  it("an edit then a regeneration of another section keeps the edit", async () => {
    const made = await written();
    expect((await edit(made, 2, { introduction: "Typed by a person." })).error).toBeNull();
    await generate(made, { version: 3, section: "deliverables" });
    const after = await latest(made);
    expect(after.sections).toMatchObject({ introduction: "Typed by a person.", project_scope: goodText.project_scope });
    // The later run did not write the introduction, so it still counts as edited by hand.
    expect(await generate(made, { version: 4, section: "introduction" })).toMatchObject({ ok: false, code: "CONFIRM_REPLACE" });
  });
});

describe("T26, T28 and T29 for one section", () => {
  useNewOwner();
  it.each(["extra_part", "all_parts", "missing_part"])("T26 %s is refused and nothing changes", async (behaviour) => {
    const made = await written("good", behaviour);
    await unchangedBy(made, async () => expect(await generate(made, { version: 2, section: "introduction" })).toMatchObject({ ok: false, code: "failed" }));
  });
  it("T26 the database refuses extra sections even if the app sent them", async () => {
    const made = await written();
    const start = await admin.rpc("start_generation", { ...target(made, 2), p_request_key: randomUUID(), p_model: "claude-sonnet-5-6", p_reserve_micros: 1000, p_target_section: "introduction" });
    await unchangedBy(made, async () => {
      for (const bad of [{ introduction: "New", pricing: "₦1" }, { pricing: "₦1" }, {}, { introduction: " " }]) {
        const reply = await admin.rpc("complete_generation", { p_run_id: start.data![0].run_id, p_sections: bad, p_terms: [], p_flags: [], p_usage: {} });
        expect(reply.error?.message).toBe("INVALID_SECTIONS");
      }
    });
    // Terms sent with a section are ignored: a regeneration cannot confirm or remove one.
    await admin.rpc("complete_generation", { p_run_id: start.data![0].run_id, p_sections: { introduction: "New" }, p_terms: [], p_flags: [], p_usage: {} });
    expect((await latest(made)).commercial_terms).toHaveLength(2);
  });
  it("T28 one key makes one call and one version, and cannot be reused for another section", async () => {
    const made = await written();
    const key = randomUUID();
    const replies = await Promise.all([1, 2, 3].map(() => generate(made, { version: 2, section: "introduction", key })));
    expect(replies.every((reply) => reply.ok)).toBe(true);
    expect([(await versions(made.id)).length, stub.callsFor(made.company).length]).toEqual([3, 2]);
    expect(await generate(made, { version: 2, section: "deliverables", key })).toMatchObject({ ok: false, code: "KEY_REUSED" });
  });
});

describe("T29 and T122 for one section", () => {
  useNewOwner();
  it("an edit saved first wins, and an interrupted run expires", async () => {
    const made = await draft("good", owner, { ...complete, client_needs_summary: "Orders are missed because staff copy them by hand. [[section:slow]]" });
    await generate(made);
    const running = generate(made, { version: 2, section: "introduction" });
    await expect.poll(() => stub.callsFor(made.company).length, { timeout: 10_000 }).toBe(2);
    expect((await edit(made, 2, { next_steps: "Typed during the run." })).error).toBeNull();
    expect(await running).toMatchObject({ ok: false, code: "discarded" });
    expect((await latest(made)).sections).toMatchObject({ next_steps: "Typed during the run.", introduction: goodText.introduction });

    const start = await admin.rpc("start_generation", { ...target(made, 3), p_request_key: randomUUID(), p_model: "claude-sonnet-5-6", p_reserve_micros: 1000, p_target_section: "introduction" });
    await forceExpiry(made.id);
    const late = await admin.rpc("complete_generation", { p_run_id: start.data![0].run_id, p_sections: { introduction: "Late" }, p_terms: [], p_flags: [], p_usage: {} });
    expect(late.data![0].outcome).toBe("expired");
    expect((await versions(made.id)).length).toBe(3);
  });
});

describe("T27 a section edited by hand", () => {
  useNewOwner();
  it("is replaced only after the server is told, without calling Claude first, and can be recovered", async () => {
    const made = await written();
    await edit(made, 2, { introduction: "My own words." });
    const calls = stub.callsFor(made.company).length;
    await unchangedBy(made, async () => expect(await generate(made, { version: 3, section: "introduction" })).toMatchObject({ ok: false, code: "CONFIRM_REPLACE" }));
    expect(stub.callsFor(made.company)).toHaveLength(calls);
    expect(await generate(made, { version: 3, section: "introduction", replaceEdited: true })).toMatchObject({ ok: true, run: { resultVersion: 4 } });
    expect((await versions(made.id))[2]!.sections.introduction).toBe("My own words.");
    const restored = await admin.rpc("restore_version", { p_actor_id: owner.id, p_proposal_id: made.id, p_source_version: 3, p_expected_version: 4 });
    expect(restored.error).toBeNull();
    expect((await latest(made)).sections.introduction).toBe("My own words.");
  });
  it("an edit to one section does not ask about another", async () => {
    const made = await written();
    await edit(made, 2, { introduction: "My own words." });
    expect((await generate(made, { version: 3, section: "deliverables" })).ok).toBe(true);
  });
  it("needs text before one section can be regenerated", async () => {
    const made = await draft("good");
    expect(await generate(made, { section: "introduction" })).toMatchObject({ ok: false, code: "TEXT_NEEDED" });
    expect(stub.callsFor(made.company)).toHaveLength(0);
  });
});

describe("T128 flags after a regeneration", () => {
  useNewOwner();
  it("regenerating another section keeps the dismissal; regenerating its own section checks again", async () => {
    const made = await written("invents", "invents");
    const flag = (await latest(made)).flags.find((item: { blocking: boolean }) => item.blocking);
    await dismiss(made, 2, flag.id, "Agreed in writing by the director.");
    await generate(made, { version: 3, section: "deliverables" });
    const kept = await latest(made);
    expect(kept.flags.find((item: { id: string }) => item.id === flag.id)).toMatchObject({ status: "dismissed" });
    expect(kept.flags.some((item: { section: string; status: string }) => item.section === "deliverables" && item.status === "open")).toBe(true);
    // The pretend reply repeats the same promise in new text, so it must be judged again.
    await edit(made, 4, { next_steps: "Another version of the text." });
    await generate(made, { version: 5, section: "next_steps", replaceEdited: true });
    expect((await latest(made)).flags.find((item: { id: string }) => item.id === flag.id)).toMatchObject({ status: "open" });
  });
});

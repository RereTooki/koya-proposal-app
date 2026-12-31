import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { afterDetailsEdit } from "@/lib/generation/after-edit";
import { readStoredIntake } from "@/lib/intake/stored";
import { goodText } from "../claude-stub";
import { approver, audit, other, owner, proposal, stub, unchangedBy, versions, type Made } from "./generation-helpers";
import { admin, newVisitor, withDatabase } from "./helpers";
import { confirm, dismiss, edit, hashes, latest, price, saved, target, without } from "./section-helpers";

// Phase 3.3: editing sections, confirming terms and dismissing flags, in the real database.

describe("T130 editing sections", () => {
  it("saves a new version, records who and which section, and keeps every other hash and the old version", async () => {
    const made = await saved();
    const before = await versions(made.id);
    expect((await edit(made, 2, { project_scope: "New scope.", recommended_approach: before[1]!.sections.recommended_approach })).data).toBe(3);
    const after = await versions(made.id);
    expect(after.slice(0, 2)).toEqual(before);
    expect(after[2]).toMatchObject({ change_kind: "manual_edit", author_id: owner.id, sections: { ...before[1]!.sections, project_scope: "New scope." } });
    expect(without(hashes(after[2]!.sections), "project_scope")).toEqual(without(hashes(before[1]!.sections), "project_scope"));
    expect((await audit(made.id)).at(-1)).toMatchObject({ action: "sections.edited", details: { version: 3, sections: ["project_scope"] }, version_id: after[2]!.id });
  });
  it("T18 of two edits at once, one saves; a repeat of the saved one is recognised", async () => {
    const made = await saved();
    const replies = await Promise.all([edit(made, 2, { introduction: "First." }), edit(made, 2, { introduction: "Second." })]);
    expect(replies.map((reply) => reply.error?.message ?? "saved").sort()).toEqual(["VERSION_CONFLICT", "saved"]);
    const winner = (await latest(made)).sections.introduction as string;
    expect((await edit(made, 2, { introduction: winner })).data).toBe(3);
    expect((await versions(made.id)).length).toBe(3);
  });
  it("refuses Timeline, Pricing, unknown, empty and unchanged text", async () => {
    const made = await saved();
    await unchangedBy(made, async () => {
      for (const bad of [{ pricing: "₦1" }, { timeline: "Tomorrow" }, { other: "x" }, { introduction: "  " }, { introduction: 5 }, []]) expect((await edit(made, 2, bad)).error?.message).toBe("INVALID_SECTIONS");
      expect((await edit(made, 2, {})).error?.message).toBe("NO_CHANGES");
      expect((await edit(made, 2, { introduction: goodText.introduction })).error?.message).toBe("NO_CHANGES");
    });
  });
  it("withdraws a pending approval", async () => {
    const made = await saved();
    await confirm(made, 2, "price", price);
    await confirm(made, 3, "timeline", { text: "8 weeks" });
    const version = await latest(made);
    const sent = await owner.client.rpc("submit_for_approval", { p_proposal_id: made.id, p_version_id: version.id, p_confirmed_term_ids: ["price", "timeline"] });
    expect(sent.error).toBeNull();
    await edit(made, 4, { introduction: "Changed after submission." });
    expect((await owner.client.from("approval_requests").select("status").eq("proposal_id", made.id).single()).data!.status).toBe("superseded");
    expect((await proposal(made.id)).status).toBe("ready_for_review");
  });
});

describe("T123 and T131 confirming price and timeline", () => {
  it("confirms exact values, keeps old versions, and submission needs both", async () => {
    const made = await saved();
    expect((await proposal(made.id)).status).toBe("needs_clarification");
    expect((await confirm(made, 2, "price", price)).data).toBe(3);
    expect((await confirm(made, 2, "price", price)).data).toBe(3);
    expect((await confirm(made, 3, "timeline", { text: "8 weeks" })).data).toBe(4);
    const all = await versions(made.id);
    expect(all.map((version) => version.commercial_terms.map((term: { status: string }) => term.status))).toEqual([[], ["unresolved", "unresolved"], ["confirmed", "unresolved"], ["confirmed", "confirmed"]]);
    expect(all[3]!.sections).toEqual(all[1]!.sections);
    expect((await proposal(made.id)).status).toBe("ready_for_review");
    expect((await audit(made.id)).at(-1)).toMatchObject({ action: "term.confirmed", details: { term: "timeline", value: { text: "8 weeks" } } });
    expect((await confirm(made, 4, "price", price, false)).data).toBe(5);
    expect((await proposal(made.id)).status).toBe("needs_clarification");
  });
  it("refuses a value that is not the recorded one", async () => {
    const made = await saved();
    await unchangedBy(made, async () => {
      for (const [id, value] of [["price", { ...price, max_minor: 500000001 }], ["price", { ...price, currency: "USD" }], ["timeline", { text: "9 weeks" }], ["timeline", {}], ["other", price]] as const) {
        expect((await confirm(made, 2, id, value)).error?.message).toBe("TERM_CHANGED");
      }
    });
  });
  it("an old confirmation, or a page opened before a change, cannot confirm a new value", async () => {
    const made = await saved();
    await confirm(made, 2, "price", price);
    const v3 = await latest(made);
    // Even if stale terms were carried over by mistake, the details no longer match them.
    await admin.rpc("save_version", { ...target(made, 3), p_change_kind: "intake", p_intake: { ...v3.intake, estimated_pricing: { ...v3.intake.estimated_pricing, max_minor: 600000000, min_minor: 600000000 } },
      p_sections: v3.sections, p_terms: v3.commercial_terms.map((term: object) => ({ ...term, status: "unresolved" })), p_sources: [], p_flags: [] });
    expect((await confirm(made, 3, "price", price)).error?.message).toBe("VERSION_CONFLICT");
    expect((await confirm(made, 4, "price", price)).error?.message).toBe("TERM_CHANGED");
    expect((await versions(made.id))[2]!.commercial_terms[0].status).toBe("confirmed");
  });
});

describe("T132 rebuilding Timeline and Pricing", () => {
  const rebuild = (made: Made, version: number, terms: unknown[], replace = false, section = "pricing", text = "Proposed price: ₦5,000,000 (NGN)") =>
    admin.rpc("rebuild_section", { ...target(made, version), p_section: section, p_text: text, p_terms: terms, p_flags: [], p_replace_edited: replace });
  it("needs confirmation for other words, never calls Claude, and keeps every other hash", async () => {
    const made = await saved();
    const v2 = await latest(made);
    expect((await rebuild(made, 2, v2.commercial_terms)).error?.message).toBe("NO_CHANGES");
    await admin.rpc("save_version", { ...target(made, 2), p_change_kind: "manual_edit", p_intake: v2.intake, p_sections: { ...v2.sections, pricing: "Agreed by phone." }, p_terms: v2.commercial_terms, p_sources: [], p_flags: [] });
    const calls = stub.callsFor(made.company).length;
    expect((await rebuild(made, 3, v2.commercial_terms)).error?.message).toBe("CONFIRM_REPLACE");
    expect((await rebuild(made, 3, v2.commercial_terms.map((term: object) => ({ ...term, status: "confirmed" })), true)).error?.message).toBe("TERM_CHANGED");
    expect((await rebuild(made, 3, v2.commercial_terms, true)).data).toBe(4);
    expect(stub.callsFor(made.company)).toHaveLength(calls);
    expect((await latest(made)).sections).toEqual(v2.sections);
    const entry = (await audit(made.id)).at(-1)!;
    expect(entry).toMatchObject({ action: "section.rebuilt", version_id: null });
    expect(without(entry.details.hashes_after, "pricing")).toEqual(without(entry.details.hashes_before, "pricing"));
    expect((await rebuild(made, 4, [], true, "introduction", "x")).error?.message).toBe("INVALID_SECTIONS");
  });
});

describe("T127 dismissing a flag", () => {
  it("needs a written reason, keeps it with the version and history, and leaves the old version alone", async () => {
    const made = await saved({ next_steps: "We guarantee delivery in 6 weeks for ₦2,000,000 with a 50% discount." });
    const v2 = await latest(made);
    const blocking = v2.flags.filter((flag: { blocking: boolean }) => flag.blocking) as { id: string; text: string }[];
    expect(blocking.length).toBeGreaterThan(2);
    await unchangedBy(made, async () => {
      for (const reason of [null, "", "   \n ", "too short"]) expect((await dismiss(made, 2, blocking[0]!.id, reason)).error?.message).toBe("REASON_REQUIRED");
      expect((await dismiss(made, 2, "no-such-flag", "A perfectly good reason.")).error?.message).toBe("FLAG_NOT_OPEN");
    });
    let version = 2;
    for (const flag of blocking) {
      expect((await owner.client.rpc("get_version_blockers", { p_version_id: (await latest(made)).id })).data).toContain(`OPEN_FLAG:${flag.id}`);
      expect((await dismiss(made, version, flag.id, "  Agreed in writing by the director. ")).data).toBe(++version);
      expect((await dismiss(made, version - 1, flag.id, "Agreed in writing by the director.")).data).toBe(version);
    }
    const after = await latest(made);
    expect((await versions(made.id))[1]).toEqual(v2);
    expect(after.sections).toEqual(v2.sections);
    expect(after.flags.find((flag: { id: string }) => flag.id === blocking[0]!.id)).toMatchObject({ status: "dismissed", reason: "Agreed in writing by the director.", dismissed_by: owner.id, dismissed_name: "Test genowner" });
    expect((await dismiss(made, version, blocking[0]!.id, "Trying to change the reason.")).error?.message).toBe("FLAG_NOT_OPEN");
    expect((await audit(made.id)).at(-1)).toMatchObject({ action: "flag.dismissed", version_id: after.id, details: { reason: "Agreed in writing by the director.", section: "next_steps" } });

    // The approver reads the reason once the proposal is submitted, and not before.
    const read = () => approver.client.from("proposal_versions").select("flags").eq("id", version_id).maybeSingle();
    await confirm(made, version, "price", price).then(({ error }) => expect(error).toBeNull());
    await confirm(made, version + 1, "timeline", { text: "8 weeks" }).then(({ error }) => expect(error).toBeNull());
    expect((await latest(made)).flags).toEqual(after.flags);
    const version_id = (await latest(made)).id as string;
    expect((await read()).data).toBeNull();
    expect((await owner.client.rpc("submit_for_approval", { p_proposal_id: made.id, p_version_id: version_id, p_confirmed_term_ids: ["price", "timeline"] })).error).toBeNull();
    expect(JSON.stringify((await read()).data)).toContain("Agreed in writing by the director.");
  });
  it("T133 no change to other words can remove a flag, even if the app sends an empty list", async () => {
    const made = await saved({ next_steps: "We guarantee delivery in 6 weeks." });
    const { flags } = await latest(made);
    expect(flags.length).toBe(2);
    expect((await edit(made, 2, { introduction: "Hello." })).data).toBe(3);
    expect((await confirm(made, 3, "price", price)).data).toBe(4);
    expect((await latest(made)).flags).toEqual(flags);
    expect((await edit(made, 4, { next_steps: "Please reply." })).data).toBe(5);
    expect((await latest(made)).flags).toEqual([]);
  });
  it("no other change can add or alter a dismissal", async () => {
    const made = await saved({ next_steps: "We guarantee delivery in 6 weeks for ₦2,000,000 with a 50% discount." });
    const flags = (await latest(made)).flags.map((flag: object) => ({ ...flag, status: "dismissed", reason: "Made up by the caller." }));
    await unchangedBy(made, async () => {
      expect((await edit(made, 2, { introduction: "Hi" }, flags)).error?.message).toBe("INVALID_FLAGS");
      expect((await admin.rpc("set_term_confirmed", { ...target(made, 2), p_term_id: "price", p_value: price, p_confirmed: true, p_flags: flags })).error?.message).toBe("INVALID_FLAGS");
    });
  });
});

describe("T135 to T138 support from call details, in the database", () => {
  const sentence = "We guarantee two rounds of revisions.";
  const backing = "Koya guarantees two rounds of revisions.";
  /** Saves edited call details exactly as the edit form does. */
  async function editDetails(made: Made, version: number, changes: object) {
    const base = (await versions(made.id))[version - 1]!;
    const after = { ...base.intake, ...changes };
    const kept = afterDetailsEdit(base, readStoredIntake(base.intake), readStoredIntake(after));
    const { error } = await admin.rpc("save_version", { ...target(made, version), p_change_kind: "intake", p_intake: after, p_sections: kept.sections, p_terms: kept.terms, p_sources: [], p_flags: kept.flags });
    expect(error).toBeNull();
    return latest(made);
  }
  const blockers = async (id: string) => (await owner.client.rpc("get_version_blockers", { p_version_id: id })).data as string[];

  it("T137 adding support makes a note, removing it blocks again, and every version keeps its own record", async () => {
    const made = await saved({ next_steps: sentence });
    const v2 = await latest(made);
    const flag = v2.flags[0].id as string;
    expect(await blockers(v2.id)).toContain(`OPEN_FLAG:${flag}`);

    const v3 = await editDetails(made, 2, { goals_and_objectives: backing });
    expect(v3.flags).toMatchObject([{ id: flag, blocking: false, status: "open", support: { field: "Goals and objectives", quote: backing } }]);
    expect(await blockers(v3.id)).not.toContain(`OPEN_FLAG:${flag}`);
    // The notes do not confirm the price or the timeline.
    expect(await blockers(v3.id)).toEqual(expect.arrayContaining(["NO_CONFIRMED_PRICE", "NO_CONFIRMED_TIMELINE"]));
    const refused = await owner.client.rpc("submit_for_approval", { p_proposal_id: made.id, p_version_id: v3.id, p_confirmed_term_ids: ["price", "timeline"] });
    expect(refused.error?.message).toBe("NOT_READY");

    // Changes that do not touch the supporting words keep the note.
    expect((await confirm(made, 3, "price", price)).data).toBe(4);
    expect((await latest(made)).flags).toEqual(v3.flags);

    const v5 = await editDetails(made, 4, { goals_and_objectives: "Fewer missed orders." });
    expect(v5.flags).toMatchObject([{ id: flag, blocking: true }]);
    expect(v5.flags[0].support).toBeUndefined();
    const all = await versions(made.id);
    expect([all[1]!.flags[0].blocking, all[2]!.flags[0].blocking, all[4]!.flags[0].blocking]).toEqual([true, false, true]);
    expect(all.map((version) => version.author_id)).toEqual(all.map(() => owner.id));
  });

  it("T136 notes repeating a price do not confirm it or clear the flag", async () => {
    const made = await saved({ next_steps: "The price is ₦4,000,000." });
    const v3 = await editDetails(made, 2, { goals_and_objectives: "The price is ₦4,000,000." });
    expect(v3.flags).toMatchObject([{ kind: "money", blocking: true }]);
  });

  it("T138 a reason for one sentence does not dismiss another", async () => {
    const made = await saved({ next_steps: "We guarantee the uptime. We guarantee a refund." });
    const flags = (await latest(made)).flags.filter((item: { kind: string }) => item.kind === "guarantee");
    expect(flags).toHaveLength(2);
    expect((await dismiss(made, 2, flags[0].id, "Agreed in writing by the director.")).data).toBe(3);
    const after = await latest(made);
    expect(after.flags.find((item: { id: string }) => item.id === flags[1].id)).toMatchObject({ status: "open", blocking: true });
    expect(await blockers(after.id)).toContain(`OPEN_FLAG:${flags[1].id}`);
  });
});

describe("T48 and T121 access to the new functions", () => {
  it("people cannot call them, and nobody can act on another person's proposal", async () => {
    const made = await saved();
    const calls: [string, object][] = [
      ["edit_sections", { p_changes: { introduction: "Hacked" }, p_flags: [] }],
      ["rebuild_section", { p_section: "pricing", p_text: "₦1", p_terms: [], p_flags: [], p_replace_edited: true }],
      ["set_term_confirmed", { p_term_id: "price", p_value: price, p_confirmed: true, p_flags: [] }],
      ["dismiss_flag", { p_flag_id: "x", p_reason: "A perfectly good reason." }],
      ["start_generation", { p_request_key: randomUUID(), p_model: "claude-sonnet-5-6", p_reserve_micros: 1, p_target_section: "introduction" }],
    ];
    await unchangedBy(made, async () => {
      for (const [name, args] of calls) {
        for (const client of [owner.client, other.client, approver.client, newVisitor()]) expect((await client.rpc(name, { ...target(made, 2), ...args })).error?.code, name).toBe("42501");
        for (const person of [other, approver]) expect((await admin.rpc(name, { ...target(made, 2, person), ...args })).error?.message, name).toBe("NOT_FOUND");
      }
    });
    await withDatabase(async (db) => {
      const { rows } = await db.query("select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and proname in ('all_parts', 'target_parts', 'check_dismissals', 'merge_flags', 'open_for_change', 'conflict', 'close_run', 'hand_edited_parts', 'edit_sections') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))");
      expect(rows).toEqual([]);
    });
  });
});

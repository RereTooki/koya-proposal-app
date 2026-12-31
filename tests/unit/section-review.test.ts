import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { afterDetailsEdit } from "@/lib/generation/after-edit";
import { callClaude } from "@/lib/generation/claude";
import { checkCommitments, type Flag } from "@/lib/generation/commitments";
import { buildSystemPrompt, buildUserMessage } from "@/lib/generation/prompt";
import { recheckFlags } from "@/lib/generation/recheck";
import { readParts } from "@/lib/generation/schema";
import { buildTerms, writeAppParts } from "@/lib/generation/sections";
import { partName, partsOf, visibleSections, writtenSections, type WrittenSection } from "@/lib/generation/visible";
import { readStoredIntake } from "@/lib/intake/stored";
import { changedItems } from "@/lib/versions";
import { goodText, startStub } from "../claude-stub";

const intake = readStoredIntake({
  client_name: "Ngozi", company_name: "Acme", client_needs_summary: "Orders are missed. They lose $20,000 a month.", project_scope: "A portal.",
  proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "INTERNAL: 10% discount" },
});
const sections = { ...goodText, ...writeAppParts(intake), next_steps: "We guarantee it for ₦2,000,000." };
const priced = (amount: number) => ({ ...intake, estimated_pricing: { ...intake.estimated_pricing, min_minor: amount, max_minor: amount } });
const dismissed = (flags: Flag[]) => flags.map((flag) => ({ ...flag, status: "dismissed" as const, reason: "Agreed by the director.", dismissed_name: "Sam" }));
const open = checkCommitments(sections, intake);
const status = (flags: Flag[]) => flags.map((flag) => `${flag.kind}:${flag.blocking ? "blocks" : "note"}:${flag.status}`).sort();

describe("one section at a time", () => {
  let stub: Awaited<ReturnType<typeof startStub>>;
  beforeAll(async () => { stub = await startStub(); });
  afterAll(() => stub.stop());
  const call = (section: WrittenSection, behaviour: string) => callClaude({ apiKey: "made-up-key-for-tests", model: "claude-sonnet-5-6", baseURL: stub.url },
    buildSystemPrompt(partsOf(section)), `[[section:${behaviour}]]`, partsOf(section), 5000);

  it.each(writtenSections)("%s: asks for and accepts only its own parts", async (section) => {
    const result = await call(section, "good");
    expect(result.ok && Object.keys(result.text).sort()).toEqual([...partsOf(section)].sort());
    const { schema } = stub.calls.at(-1)!.body.output_config.format as { schema: Record<string, unknown> };
    expect(schema).toMatchObject({ required: partsOf(section), additionalProperties: false });
    expect(Object.keys(schema.properties as object)).toEqual(partsOf(section));
  });
  it.each(["extra_part", "all_parts", "missing_part", "empty_part", "oversized", "wrong_type"])("T26 refuses a reply with %s", async (behaviour) =>
    expect(await call("introduction", behaviour)).toMatchObject({ ok: false }));
  it("tells Claude nothing about price, timeline or the internal note", () => {
    const told = buildSystemPrompt(partsOf("introduction")) + buildUserMessage(intake, partsOf("introduction"));
    expect(told).not.toMatch(/INTERNAL|8 weeks|500000000|5,000,000/);
    expect(told).toContain("Write one part:");
    expect(told).not.toContain("- deliverables:");
  });
  it("covers every stored part exactly once", () => {
    expect(visibleSections.flatMap(({ parts }) => parts.map(([key]) => key))).toEqual(["introduction", "project_scope", "recommended_approach", "deliverables", "timeline", "pricing", "next_steps"]);
    expect(partName("project_scope")).toBe("Proposed Solution: Project scope");
  });
  it("typed text must fill exactly the parts of its section", () => {
    expect(readParts({ project_scope: " A \r\n", recommended_approach: "B" }, partsOf("proposed_solution"))).toEqual({ project_scope: "A", recommended_approach: "B" });
    for (const bad of [{ project_scope: "A" }, { project_scope: "A", recommended_approach: " " }, { project_scope: "A", recommended_approach: "B", pricing: "₦1" }, { project_scope: "A", recommended_approach: "x".repeat(5001) }, null]) {
      expect(readParts(bad, partsOf("proposed_solution"))).toBeNull();
    }
  });
});

describe("T127 and T128 what happens to flags after a change", () => {
  const before = { sections, intake, flags: dismissed(open) };
  it("starts with blocking flags", () => expect(status(open)).toEqual(["guarantee:blocks:open", "money:blocks:open"]));
  it("keeps a reason while its words and the terms are the same", () =>
    expect(recheckFlags(before, { sections: { ...sections, introduction: "Hello." }, intake })).toEqual(before.flags));
  it("checks a changed section afresh and drops its old reasons", () =>
    expect(status(recheckFlags(before, { sections: { ...sections, next_steps: "We guarantee all of it." }, intake }))).toEqual(["guarantee:blocks:open"]));
  it("opens reasons again when the recorded price changes", () =>
    expect(status(recheckFlags(before, { sections: { ...sections, ...writeAppParts(priced(600000000)) }, intake: priced(600000000) }))).toEqual(["guarantee:blocks:open", "money:blocks:open"]));
  it("closes when the recorded price becomes the stated one", () =>
    expect(status(recheckFlags({ ...before, flags: open }, { sections: { ...sections, ...writeAppParts(priced(200000000)) }, intake: priced(200000000) }))).toEqual(["guarantee:blocks:open"]));
});

describe("T135 a claim is supported only when a call detail states it", () => {
  const claim = "We guarantee two rounds of revisions.";
  const check = (text: string, detail: string, section = "next_steps") =>
    checkCommitments({ [section]: text }, { ...intake, goals_and_objectives: detail }).map((flag) => (flag.blocking ? "blocks" : "note"));

  it.each([
    [claim, "Koya guarantees two rounds of revisions."],
    [claim, "- We will guarantee two rounds of revisions"],
    ["We guarantee 2 rounds of revisions.", "We guarantee two rounds of revisions."],
    ["You get unlimited revisions.", "They get unlimited revisions."],
  ])("%s is a note when the details say: %s", (text, detail) => expect(check(text, detail)).toEqual(["note"]));

  it.each([
    ["only the word", "A guarantee matters to them."],
    ["a request", "The client asked whether we guarantee two rounds of revisions."],
    ["a wish", "They want us to guarantee two rounds of revisions."],
    ["a question", "We guarantee two rounds of revisions?"],
    ["a denial", "We do not guarantee two rounds of revisions."],
    ["a short denial", "We don't guarantee two rounds of revisions."],
    ["a hedge", "We might guarantee two rounds of revisions."],
    ["a limit left out", "We guarantee two rounds of revisions only for the home page."],
    ["a limit after a semicolon", "We guarantee two rounds of revisions; only for the home page."],
    ["another subject", "We guarantee two rounds of testing."],
    ["another number", "We guarantee three rounds of revisions."],
    ["the other side promising", "They guarantee two rounds of revisions."],
    ["words spread over sentences", "We guarantee it. There are two rounds of revisions."],
  ])("stays blocking for %s", (_name, detail) => expect(check(claim, detail)).toEqual(["blocks"]));

  it("does not accept the same amount used for something else", () => {
    expect(check("You will save ₦2,000,000 a month.", "They lose ₦2,000,000 a month.")).toEqual(["blocks"]);
    expect(check("You lose ₦2,000,000 a month.", "They lose ₦2,000,000 a month.")).toEqual(["note"]);
    expect(check("We guarantee it.", "We guarantee it.")).toEqual(["blocks"]);
  });
  it("records which detail and words supported it", () => {
    const [flag] = checkCommitments({ next_steps: claim }, { ...intake, goals_and_objectives: "Koya guarantees two rounds of revisions." });
    expect(flag).toMatchObject({ sentence: claim, blocking: false, status: "open", support: { field: "Goals and objectives", quote: "Koya guarantees two rounds of revisions." } });
  });
});

describe("T136 call notes never stand in for the price or timeline", () => {
  it.each([
    "The price is ₦4,000,000.", "Our fee is ₦4,000,000.", "It will cost ₦4,000,000.", "You pay ₦4,000,000 upfront.", "A 10% discount applies.",
    "We will deliver the portal in 6 weeks.", "The project takes 6 weeks.", "The portal will be live by 3 May.", "We will deliver on time.",
  ])("blocks even when the notes repeat it exactly: %s", (text) => {
    const flags = checkCommitments({ next_steps: text }, { ...intake, goals_and_objectives: text });
    expect(flags.length).toBeGreaterThan(0);
    expect(flags.every((flag) => flag.blocking && !flag.support)).toBe(true);
  });
  it.each(["timeline", "pricing"])("nothing in the %s section can be supported by notes", (section) => {
    const text = "Training takes 3 days.";
    expect(checkCommitments({ [section]: text }, { ...intake, recommended_services: text }).map((flag) => flag.blocking)).toEqual([true]);
  });
});

describe("T137 supporting details that change", () => {
  const text = { next_steps: "We guarantee two rounds of revisions." };
  const bare = { ...intake, goals_and_objectives: "" };
  const backed = { ...intake, goals_and_objectives: "Koya guarantees two rounds of revisions." };
  const at = (details: typeof intake, flags: Flag[] = checkCommitments(text, details)) => ({ sections: text, intake: details, flags });

  it("adding support turns a blocking flag into a note, and removing it blocks again", () => {
    const noted = recheckFlags(at(bare), { sections: text, intake: backed });
    expect(status(noted)).toEqual(["guarantee:note:open"]);
    expect(status(recheckFlags(at(backed, noted), { sections: text, intake: bare }))).toEqual(["guarantee:blocks:open"]);
  });
  it("a person's dismissal stays a dismissal when support arrives or goes", () => {
    const closed = dismissed(checkCommitments(text, bare));
    expect(recheckFlags(at(bare, closed), { sections: text, intake: backed })).toEqual(closed);
  });
});

describe("T138 one reason never covers another sentence", () => {
  const one = { next_steps: "We guarantee the uptime." };
  const two = { next_steps: "We guarantee the uptime. We guarantee a refund." };
  it("gives each sentence its own flag, keeping the first identifier", () => {
    const flags = checkCommitments(two, intake).filter((flag) => flag.kind === "guarantee");
    expect(flags.map((flag) => flag.sentence)).toEqual(["We guarantee the uptime.", "We guarantee a refund."]);
    expect(flags[0]!.id).toBe(checkCommitments(one, intake)[0]!.id);
    expect(flags[1]!.id).toBe(`${flags[0]!.id}-2`);
  });
  it("does not carry a reason to a sentence added later", () => {
    const before = { sections: one, intake, flags: dismissed(checkCommitments(one, intake)) };
    expect(recheckFlags(before, { sections: two, intake }).map((flag) => flag.status)).not.toContain("dismissed");
  });
});

describe("T123 price or timeline changed after generation", () => {
  const confirmed = buildTerms(intake, []).map((term) => ({ ...term, status: "confirmed" }));
  const saved = { sections: { ...sections, next_steps: "The price is ₦5,000,000 over 8 weeks." }, commercial_terms: confirmed, flags: [] };
  it("removes only the changed confirmation, rewrites the text and flags the old value elsewhere", () => {
    const kept = afterDetailsEdit(saved, intake, priced(600000000));
    expect(kept.terms.map((term) => [term.id, term.status])).toEqual([["price", "unresolved"], ["timeline", "confirmed"]]);
    expect(kept.sections.pricing).toBe("Proposed price: ₦6,000,000 (NGN)");
    expect(kept.flags).toMatchObject([{ section: "next_steps", kind: "money", blocking: true, text: "₦5,000,000" }]);
  });
  it("a value changed and changed back is not confirmed again", () => {
    const away = afterDetailsEdit(saved, intake, priced(600000000));
    const back = afterDetailsEdit({ sections: away.sections, commercial_terms: away.terms, flags: away.flags }, priced(600000000), intake);
    expect(back.terms.find((term) => term.id === "price")!.status).toBe("unresolved");
  });
});

describe("T25 other commercial commitments", () => {
  const kinds = (text: string) => checkCommitments({ introduction: text }, intake).map((flag) => flag.kind);
  it.each([
    ["You get unlimited changes.", "terms"], ["A 5 part plan with lifetime access.", "terms"], ["Half is paid upfront.", "terms"], ["A deposit is needed.", "terms"], ["Pay in three instalments.", "terms"],
    ["This is a fixed-price project.", "terms"], ["You can cancel at any time.", "terms"], ["There are no hidden fees.", "terms"], ["We offer exclusivity.", "terms"],
    ["The cost is 7,000,000 in all.", "money"], ["The total comes to 7 million.", "money"], ["It is payable in US dollars.", "money"],
  ])("blocks: %s", (text, kind) => expect(kinds(text)).toContain(kind));
  it.each(["The cost is 5,000,000 in all.", "The price is ₦ 5,000,000.", "The price is 5 million.", "You pay in naira.", "The portal handles 10,000 orders.", "We work with your team exclusively on tracking.", "The total number of screens is 12."])("accepts: %s", (text) => expect(kinds(text)).toEqual([]));
  it("a discount typed into the timeline is still flagged, even in the Timeline section", () => {
    const sneaky = { ...intake, proposed_timeline: "8 weeks with a 50% discount" };
    expect(checkCommitments({ timeline: writeAppParts(sneaky).timeline }, sneaky).map((flag) => flag.kind)).toEqual(["percentage", "discount"]);
  });
});

describe("version history names the sections that changed", () => {
  const content = (text: object, flags: unknown[] = []) => ({ intake, sections: text, commercial_terms: [], flags });
  it("lists them", () => {
    expect(changedItems(content(sections), content({ ...sections, introduction: "Hi", project_scope: "New" }))).toEqual(["Proposal text (Introduction, Proposed Solution: Project scope)"]);
    expect(changedItems(content(sections), content(sections, open))).toEqual(["Statements to check"]);
  });
});

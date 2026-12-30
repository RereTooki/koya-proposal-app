import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDrafts, draftKey, hasDrafts, readDraft, removeStaleDrafts, writeDraft, type Draft } from "@/lib/intake/draft-storage";
import { blankValues, describeChoice, hasChanges, mergeLatest, toFormValues, type Values } from "@/lib/intake/form-values";
import { describePricing, readStoredIntake } from "@/lib/intake/stored";
import { termsAfterEdit } from "@/lib/intake/terms";
import { validateIntake, type Intake } from "@/lib/intake/validate";

const base: Values = { ...blankValues, client_name: "Amara", company_name: "Harbour", project_scope: "A portal", price_type: "fixed", currency: "NGN", price_min: "5,000" };
const intakeOf = (values: Values): Intake => {
  const result = validateIntake(values);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.intake;
};

describe("loading saved details into the form", () => {
  it.each<[string, Partial<Values>]>([
    ["a fixed price", {}],
    ["a range with pence", { price_type: "range", price_min: "0.29", price_max: "9,999,999,999,999.99" }],
    ["half a range", { price_type: "range", price_max: "7,500" }],
    ["a price without a currency", { currency: "" }],
    ["no price", { price_type: "", currency: "", price_min: "" }],
  ])("%s survives saving and loading unchanged", (_name, changes) => {
    const values = { ...base, ...changes };
    expect(toFormValues(intakeOf(values))).toEqual(values);
  });
  it("treats details missing from an older record as not known", () => {
    const stored = readStoredIntake({ client_name: "Amara", estimated_pricing: "about five" });
    expect(stored).toMatchObject({ client_name: "Amara", proposed_timeline: "", estimated_pricing: { currency: null, min_minor: null } });
    expect(readStoredIntake(null).company_name).toBe("");
  });
  it("says which parts of a price are not known", () => {
    const price = (changes: Partial<Values>) => describePricing(intakeOf({ ...base, ...changes }).estimated_pricing);
    expect(price({})).toBe("₦5,000 (NGN)");
    expect(price({ currency: "" })).toBe("5,000 (currency not known)");
    expect(price({ price_type: "range", price_max: "" })).toBe("₦5,000 to not known (NGN)");
    expect(price({ price_min: "" })).toBe("Amount not known (NGN)");
    expect(price({ price_type: "", currency: "", price_min: "" })).toBeNull();
  });
});

describe("T18 combining two people's changes", () => {
  it("keeps changes made by only one person", () => {
    const { values, conflicts } = mergeLatest(base, { ...base, project_scope: "Mine" }, { ...base, client_name: "Theirs" });
    expect(values).toMatchObject({ project_scope: "Mine", client_name: "Theirs" });
    expect(conflicts).toEqual({});
  });
  it("lists something both changed, and keeps my text until I choose", () => {
    const { values, conflicts } = mergeLatest(base, { ...base, project_scope: "Mine" }, { ...base, project_scope: "Theirs" });
    expect(values.project_scope).toBe("Mine");
    expect(conflicts).toEqual({ project_scope: { project_scope: "Theirs" } });
  });
  it("does not call the same change a conflict", () => {
    expect(mergeLatest(base, { ...base, project_scope: "Same" }, { ...base, project_scope: "Same" }).conflicts).toEqual({});
  });
  it("never mixes one person's amount with another's currency", () => {
    const { values, conflicts } = mergeLatest(base, { ...base, price_min: "6,000" }, { ...base, currency: "USD" });
    expect(values).toMatchObject({ currency: "NGN", price_min: "6,000" });
    expect(conflicts.price_type).toEqual({ price_type: "fixed", currency: "USD", price_min: "5,000", price_max: "" });
    expect(describeChoice("price_type", conflicts.price_type!)).toBe("Fixed: 5,000 (USD)");
  });
  it("keeps an open choice open when yet another version arrives", () => {
    const second = { ...base, project_scope: "Theirs" };
    const mine = { ...base, project_scope: "Mine" };
    const first = mergeLatest(base, mine, second);
    const third = mergeLatest(second, first.values, { ...second, client_name: "New name" }, first.conflicts);
    expect(third.values).toMatchObject({ project_scope: "Mine", client_name: "New name" });
    expect(third.conflicts).toEqual({ project_scope: { project_scope: "Theirs" } });
  });
  it("ignores outer spaces and hidden amounts when looking for changes", () => {
    expect(hasChanges({ ...base, project_scope: " A portal\r\n", price_max: "9" }, base)).toBe(false);
    expect(hasChanges({ ...base, project_scope: "" }, base)).toBe(true);
  });
});

describe("confirmed terms after an edit", () => {
  const terms = [{ id: "p", type: "price", status: "confirmed" }, { id: "t", type: "duration", status: "confirmed" }, { id: "d", type: "discount", status: "excluded" }];
  const statuses = (changes: Partial<Values>) => termsAfterEdit(terms, intakeOf(base), intakeOf({ ...base, ...changes })).map((term) => term.status);
  it.each<[string, Partial<Values>, string[]]>([
    ["other text", { project_scope: "New" }, ["confirmed", "confirmed", "excluded"]],
    ["the price", { price_min: "5,000.01" }, ["unresolved", "confirmed", "excluded"]],
    ["the currency", { currency: "USD" }, ["unresolved", "confirmed", "excluded"]],
    ["the timeline", { proposed_timeline: "9 weeks" }, ["confirmed", "unresolved", "excluded"]],
  ])("changing %s", (_name, changes, expected) => expect(statuses(changes)).toEqual(expected));
});

describe("T17 text kept in the browser tab", () => {
  const draft: Draft = { values: { ...base, project_scope: "Unsaved" }, base, version: 2, conflicts: { project_scope: { project_scope: "Theirs" } }, submissionKey: "8b0f6c5e-6a5e-4a53-9d0c-1c7f0d0b9a11", savedAt: 1_000_000 };
  const hour = 3_600_000;
  beforeEach(() => {
    const store: Record<string, string> = {};
    const methods = { getItem: (key: string) => store[key] ?? null, setItem: (key: string, value: string) => { store[key] = value; }, removeItem: (key: string) => { delete store[key]; } };
    vi.stubGlobal("sessionStorage", new Proxy(store, { get: (target, key: string) => (methods as Record<string, unknown>)[key] ?? target[key] }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("reads back exactly what was kept, for 12 hours", () => {
    writeDraft(draftKey("a", "p1"), draft);
    expect(readDraft(draftKey("a", "p1"), draft.savedAt + 11 * hour)).toEqual(draft);
    expect(readDraft(draftKey("a", "p1"), draft.savedAt + 12 * hour)).toBeNull();
    expect(readDraft(draftKey("b", "p1"), draft.savedAt)).toBeNull();
    expect(readDraft(draftKey("a", null), draft.savedAt)).toBeNull();
  });
  it("removes old, damaged and other people's text, and nothing else", () => {
    writeDraft(draftKey("a", "p1"), draft);
    writeDraft(draftKey("a", "p2"), { ...draft, savedAt: draft.savedAt - 13 * hour });
    writeDraft(draftKey("b", "p1"), draft);
    sessionStorage.setItem(draftKey("a", "p3"), "{broken");
    sessionStorage.setItem("unrelated", "kept");
    removeStaleDrafts("a", draft.savedAt);
    expect(Object.keys(sessionStorage).sort()).toEqual([draftKey("a", "p1"), "unrelated"].sort());
    clearDrafts();
    expect(hasDrafts()).toBe(false);
    expect(sessionStorage.getItem("unrelated")).toBe("kept");
  });
  it("does not fail when the browser refuses storage", () => {
    vi.stubGlobal("sessionStorage", undefined);
    expect(() => { writeDraft("k", draft); clearDrafts(); }).not.toThrow();
    expect(readDraft("k")).toBeNull();
  });
});

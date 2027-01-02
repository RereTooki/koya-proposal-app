import { describe, expect, it } from "vitest";
import { checksAreCurrent, contradictionFlags, nameContradiction, openFieldConflicts, ruleContradictions, settleDetails } from "@/lib/checks/details";
import { findContradictions } from "@/lib/checks/field-conflicts";
import { summarise } from "@/lib/checks/summary";
import type { Flag } from "@/lib/generation/commitments";
import { readStoredIntake } from "@/lib/intake/stored";
import { compatible, contradictory } from "../fixtures/safeguards";

const text = (fields: object) => Object.values(fields).filter(Boolean).join(" | ");
const details = { ...readStoredIntake({}), client_name: "Amara Cole", company_name: "Harbour Ltd", client_needs_summary: "The client runs 12 branches and cannot see stock.", project_scope: "Stock system for the client's 8 branches." };
const settle = (flags: Flag[]) => flags.map((flag): Flag => ({ ...flag, status: "dismissed", reason: "Four branches close in March.", resolution: "explained" }));

describe("two fields that contradict each other", () => {
  it.each(contradictory.map((fields) => [text(fields), fields] as const))("finds: %s", (_name, fields) => {
    const found = findContradictions(fields);
    expect(found).not.toEqual([]);
    for (const { a, b } of found) {
      expect(a.field).not.toBe(b.field);
      // Both statements, in the person's own words.
      expect([fields[a.field], fields[b.field]].map((whole, index) => whole.includes([a, b][index]!.text))).toEqual([true, true]);
    }
  });
  it.each(compatible.map((fields) => [text(fields), fields] as const))("leaves alone: %s", (_name, fields) => expect(findContradictions(fields)).toEqual([]));
  it("names the kind", () => {
    const kind = (needs: string, scope: string, services = "") => findContradictions({ client_needs_summary: needs, project_scope: scope, goals_and_objectives: "", recommended_services: services })[0]?.kind;
    expect(kind("They own 12 branches.", "Stock system for the client's 8 branches.")).toBe("quantity");
    expect(kind("The clinic is based in Enugu.", "Online booking for the clinic located in Lagos.")).toBe("location");
    expect(kind("They must keep the current payroll software.", "Replace the payroll software with a new one.")).toBe("service");
    expect(kind("The client does not want a mobile app.", "Website for bookings.", "Build an Android app and a booking website.")).toBe("exclusion");
  });
  it("takes long fields without delay", () => {
    const started = performance.now();
    for (const part of ["12 branches in Lagos and ", "9 vans, 8 trucks, 7 shops, 6 tills, ", "They run 12 branches in Kano. ", "No mobile app. Build a mobile app. ", "Keep the till. Replace the till. ", "a ".repeat(12)]) {
      const long = part.repeat(Math.floor(4800 / part.length));
      findContradictions({ client_needs_summary: long, project_scope: long, goals_and_objectives: long, recommended_services: long });
    }
    expect(performance.now() - started).toBeLessThan(8000);
  });
});

describe("settling a contradiction", () => {
  const open = settleDetails({ intake: details, files: [], earlier: [] });
  it("is open at first and holds both statements, without choosing one", () => {
    expect(openFieldConflicts(open)).toMatchObject([{ kind: "field_conflict", section: "details", blocking: true, status: "open",
      detail: { field: "client_needs_summary", form_value: expect.stringContaining("12 branches"), other: { field: "project_scope", value: expect.stringContaining("8 branches") } } }]);
    expect(JSON.stringify(summarise(1, details, open, []))).toMatch(/12 branches.*8 branches/);
  });
  it("stays settled while both fields are the same, whatever else changes", () => {
    const again = settleDetails({ intake: { ...details, goals_and_objectives: "Fewer losses." }, files: [], earlier: settle(open) });
    expect(openFieldConflicts(again)).toEqual([]);
    expect(again).toMatchObject([{ status: "dismissed", reason: "Four branches close in March." }]);
  });
  it.each(["client_needs_summary", "project_scope"] as const)("opens again after any change to %s", (field) => {
    const changed = { ...details, [field]: `${details[field]} They close on Sundays.` };
    expect(openFieldConflicts(settleDetails({ intake: changed, files: [], earlier: settle(open) }))).toHaveLength(1);
    expect(checksAreCurrent(changed, [], settle(open))).toBe(false);
  });
  it("is gone when one field is corrected", () => {
    expect(settleDetails({ intake: { ...details, project_scope: "Stock system for the client's 12 branches." }, files: [], earlier: open })).toEqual([]);
  });
  it("one that Claude found is kept for the same words and dropped for new ones, which are examined again", () => {
    const intake = { ...details, project_scope: "Stock system for every shop." };
    expect(ruleContradictions(intake)).toEqual([]);
    const found = contradictionFlags(intake, [nameContradiction(intake, { kind: "service", a: { field: "client_needs_summary", text: "cannot see stock" }, b: { field: "project_scope", text: "every shop" } }, "claude")]);
    expect(openFieldConflicts(settleDetails({ intake, files: [], earlier: found }))).toHaveLength(1);
    expect(openFieldConflicts(settleDetails({ intake, files: [], earlier: settle(found), reported: found }))).toEqual([]);
    expect(settleDetails({ intake: { ...intake, project_scope: "Stock system for each shop." }, files: [], earlier: settle(found) })).toEqual([]);
  });
});

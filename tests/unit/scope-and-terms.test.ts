import { describe, expect, it } from "vitest";
import { findFileConflicts, type CheckFile } from "@/lib/checks/conflicts";
import { ruleFlags, settleDetails } from "@/lib/checks/details";
import { partsOfScope, scopeWarning } from "@/lib/intake/scope-match";
import { timelineProblem } from "@/lib/intake/timeline";
import { validateIntake, type Intake } from "@/lib/intake/validate";
import { detailWarnings } from "@/lib/intake/warnings";

const now = new Date("2027-01-04T09:00:00Z");
const form = (changes: Record<string, string> = {}): Intake => {
  const result = validateIntake({
    client_name: "Amara Obi", company_name: "Harbour Clinic", date_of_call: "2026-12-20", client_needs_summary: "Patients wait too long on the phone to book.",
    project_scope: "A booking website for 3 branches in Lagos.", proposed_timeline: "8 weeks", ...changes,
  });
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.intake;
};
const file = (text: string, filename = "brief.txt"): CheckFile => ({ id: "00000000-0000-4000-8000-000000000001", filename, text, hash: `hash of ${text}` });
const found = (changes: Record<string, string>, text: string) => findFileConflicts(form(changes), [file(text)], now).map(({ field, fileValue, message }) => ({ field, fileValue, message }));

const big = "Build a customer portal and a mobile app for Android and iOS, integrate Paystack and the ERP, migrate the existing data, set up user roles, then run user acceptance testing and staff training in all 12 branches.";

describe("a long file", () => {
  // Every sentence used to be compared by reading the whole file again. The third of these took about two minutes.
  it.each([["ordinary prose", "The team in the north looks after 9 customer orders and reports to the office every week. "], ["exclusions", "excluding the portal. we need the portal. "], ["counts", "12 branches. "]])("is compared quickly: %s", (_, text) => {
    const words = (length: number) => "12 branches. Excluding the website. ".repeat(200).slice(0, length);
    const intake = form({ client_needs_summary: words(4900), project_scope: words(4900), goals_and_objectives: words(2900) });
    const long = file(text.repeat(Math.ceil(60_000 / text.length)).slice(0, 60_000)), started = performance.now();
    findFileConflicts(intake, [long], now);
    expect(performance.now() - started).toBeLessThan(4_000);
  }, 20_000);
});

describe("whether the time fits the scope", () => {
  it("asks about a complex project with a very short time", () => {
    for (const timeline of ["3 days", "1 week", "2 weeks", "Start 11 January 2027, finish 22 January 2027", "Finish by 15 January 2027"]) expect(scopeWarning(timeline, big, "2027-01-04")?.rule, timeline).toBe("scope_short");
    expect(partsOfScope(big).length).toBeGreaterThanOrEqual(8);
  });
  it("says nothing when the time is ordinary, the work is small, or the time is not known", () => {
    expect(scopeWarning("5 months", big, "2027-01-04")).toBeNull();
    for (const scope of ["A landing page.", "An order tracking portal.", "Booking website with online payments", "Logo design and a style guide"]) expect(scopeWarning("2 weeks", scope, "2027-01-04"), scope).toBeNull();
    for (const timeline of ["", "To be agreed", "Start 11 January 2027"]) expect(scopeWarning(timeline, big, "2027-01-04"), timeline).toBeNull();
  });
  it("asks about one small piece of work with a very long time", () => {
    expect(scopeWarning("2 years", "A landing page for the clinic.", "2027-01-04")?.rule).toBe("scope_long");
    expect(scopeWarning("2 years", "Help the client improve how they work.", "2027-01-04")).toBeNull();
  });
  it("does not count work that the scope excludes", () => {
    expect(partsOfScope("A website. Data migration, staff training and a mobile app are not included.")).toEqual(["a website"]);
  });
  it("is one warning, keeps the recorded timeline, and ends its explanation when the scope or the timeline changes", () => {
    const intake = form({ proposed_timeline: "2 days", project_scope: big });
    const [warning, ...others] = detailWarnings(intake, now);
    expect(others).toEqual([]);
    expect(warning).toMatchObject({ kind: "timeline_check", field: "proposed_timeline", rule: "scope_short" });
    expect(warning!.message).toMatch(/^This delivery period appears unusually short for the requested work.*Please explain how it will be achieved/);
    const flags = ruleFlags(intake, [], now);
    expect(flags).toMatchObject([{ blocking: true, status: "open", detail: { form_value: "2 days" } }]);
    const settled = [{ ...flags[0]!, status: "dismissed" as const, reason: "Two teams work on it together." }];
    expect(settleDetails({ intake, files: [], earlier: settled, now })[0]!.status).toBe("dismissed");
    for (const change of [{ proposed_timeline: "3 days", project_scope: big }, { proposed_timeline: "2 days", project_scope: `${big} Add a chatbot.` }]) {
      expect(settleDetails({ intake: form(change), files: [], earlier: settled, now })[0]!.status).toBe("open");
    }
    expect(intake.proposed_timeline).toBe("2 days");
  });
  it("still refuses what is impossible", () => {
    for (const bad of ["0 days", "-3 weeks", "31 February 2027", "Start 10 March 2027, finish 1 March 2027", "6 to 2 weeks"]) expect(timelineProblem(bad), bad).not.toBeNull();
  });
});

describe("a length of time against a date", () => {
  it("finds a deadline that the length cannot meet, from a known start or even from today", () => {
    expect(found({ proposed_timeline: "8 weeks from 1 February 2027" }, "The deadline is 1 March 2027.")).toMatchObject([{ field: "proposed_timeline", fileValue: "1 March 2027", message: expect.stringContaining("different delivery timeline") }]);
    expect(found({ proposed_timeline: "8 weeks" }, "Delivery is due by 20 January 2027.")).toMatchObject([{ message: expect.stringContaining("starts today would finish after") }]);
    expect(found({ proposed_timeline: "Finish by 20 January 2027" }, "Timeline: 8 weeks.")).toMatchObject([{ field: "proposed_timeline", fileValue: "8 weeks", message: expect.stringContaining("different delivery timeline") }]);
  });
  it("says that they cannot be compared when no start is known", () => {
    expect(found({ proposed_timeline: "8 weeks" }, "The deadline is 30 June 2027.")).toMatchObject([{ message: expect.stringContaining("cannot be compared directly") }]);
  });
  it("accepts a deadline that the length can meet from a known start, and a file that agrees on the length", () => {
    expect(found({ proposed_timeline: "8 weeks" }, "Work starts on 1 February 2027. The deadline is 30 June 2027.")).toEqual([]);
    expect(found({ proposed_timeline: "8 weeks" }, "Timeline: 8 weeks. The deadline is 30 June 2027.")).toEqual([]);
  });
});

describe("payment terms, quantities and labelled lines", () => {
  it.each([
    ["a different deposit", { pricing_note: "50% deposit, then the balance on delivery." }, "We pay a 30% deposit before work begins.", "pricing_note"],
    ["a different time to pay", { pricing_note: "Invoices are paid within 14 days." }, "Our payment terms are net 30.", "pricing_note"],
    ["a different number of payments", { pricing_note: "Paid in 3 instalments." }, "The fee is paid in two instalments.", "pricing_note"],
    ["a different number of branches", {}, "The website must cover all 5 branches.", "project_scope"],
    ["a number written as a word", {}, "We have five branches to connect.", "project_scope"],
    ["a different place under the same label", { project_scope: "A booking website.\nLocation: Lagos Island" }, "Location: Abuja", "project_scope"],
  ])("finds %s", (_name, changes, text, field) => expect(found(changes, text)).toMatchObject([{ field }]));

  it.each([
    ["the same deposit", { pricing_note: "50% deposit." }, "A deposit of 50% is paid first."], ["terms on one side only", {}, "We pay a 30% deposit before work begins."],
    ["the same number", {}, "It covers three branches."], ["another number for something else", {}, "They had 2 branches in 2019 and have 3 branches now."],
    ["a limit that holds", { project_scope: "A booking website for up to 20 users." }, "The clinic has 12 users."], ["other things counted", {}, "340 patients called in 5 days."],
    ["the same place in other words", { project_scope: "A booking website.\nLocation: Lagos Island" }, "Location: Lagos"], ["a percentage of something else", { pricing_note: "50% deposit." }, "30% of calls are missed."],
  ])("says nothing about %s", (_name, changes, text) => expect(found(changes, text)).toEqual([]));

  it("shows both values, the file and the words around them, and reopens when either side changes", () => {
    const intake = form(), brief = file("The website must cover all 5 branches.");
    const [flag] = ruleFlags(intake, [brief], now);
    expect(flag).toMatchObject({ kind: "conflict", blocking: true, detail: { form_value: "A booking website for 3 branches in Lagos.", file_value: "5 branches", excerpt: "The website must cover all 5 branches.", files: [{ filename: "brief.txt" }] } });
    const settled = [{ ...flag!, status: "dismissed" as const, reason: "The form is right: two branches closed." }];
    const status = (changes: Record<string, string>, text: string) => settleDetails({ intake: form(changes), files: [file(text)], earlier: settled, now }).map((item) => item.status);
    expect(status({}, brief.text)).toEqual(["dismissed"]);
    expect(status({ project_scope: "A booking website for 4 branches in Lagos." }, brief.text)).toEqual(["open"]);
    expect(status({}, "The website must cover all 6 branches.")).toEqual(["open"]);
  });
});

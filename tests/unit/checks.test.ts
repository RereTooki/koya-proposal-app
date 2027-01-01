import { describe, expect, it } from "vitest";
import { findFileConflicts, type CheckFile } from "@/lib/checks/conflicts";
import { checksAreCurrent, claudeFlags, recordCorrections, settleDetails } from "@/lib/checks/details";
import { fingerprintOf } from "@/lib/checks/files";
import { savedProblems, submissionProblem } from "@/lib/checks/readiness";
import { summarise } from "@/lib/checks/summary";
import { emailSuggestion } from "@/lib/email/typos";
import type { Flag } from "@/lib/generation/commitments";
import { nameProblem, nameWarning } from "@/lib/intake/names";
import { priceLimits, priceWarnings } from "@/lib/intake/price-checks";
import { reasonProblem } from "@/lib/intake/reasons";
import { timelineProblem, timelineWarnings } from "@/lib/intake/timeline";
import { validateIntake, type Intake } from "@/lib/intake/validate";

const now = new Date("2027-01-01T12:00:00Z");
const fixed = (naira: number, changes: Partial<Intake["estimated_pricing"]> = {}): Intake["estimated_pricing"] =>
  ({ type: "fixed", currency: "NGN", min_minor: naira * 100, max_minor: naira * 100, note: "", ...changes });
const intake: Intake = {
  client_name: "Amara Cole", company_name: "Harbour Clinic", client_email: "amara@example.com", date_of_call: "2026-12-28",
  client_needs_summary: "Patients wait too long at the reception desk.", project_scope: "A website for patients of the clinic.", goals_and_objectives: "Shorter waiting times.",
  recommended_services: "Design and build.", proposed_timeline: "12 weeks", estimated_pricing: fixed(9_500_000),
};
const file = (text: string, id = "f1", filename = "brief.txt"): CheckFile => ({ id, filename, text, hash: `hash of ${text}` });
const conflicts = (text: string, changes: Partial<Intake> = {}) => findFileConflicts({ ...intake, ...changes }, [file(text)]);
const fields = (text: string, changes: Partial<Intake> = {}) => conflicts(text, changes).map(({ field }) => field);

describe("client and company names", () => {
  it.each(["!!!", "12345", "Client Name", "company name", "TBD", "N/A", "asdfghjkl", "aaaaaa"])("refuses %j", (name) => expect(nameProblem(name, "Company name")).not.toBeNull());
  it.each(["3M", "7-Eleven", "IBM", "AT&T", "X", "Ọláyínká", "株式会社", "Bjørn", "Zzyzx Mfg"])("accepts %j", (name) => expect(nameProblem(name, "Company name")).toBeNull());
  it("asks about a name that is merely unusual", () => {
    expect(nameWarning("Test Company", "Company name")).toContain("Explain");
    for (const name of ["3M", "IBM", "AT&T", "Test Harbour Ltd"]) expect(nameWarning(name, "Company name")).toBeNull();
  });
  it("is enforced by the same rules on the server and in the form", () =>
    expect(validateIntake({ client_name: "TBD", company_name: "!!!" }, now)).toMatchObject({ ok: false, errors: { client_name: expect.any(String), company_name: expect.any(String) } }));
});

describe("reasons and comments", () => {
  it.each(["", "ok", "yes yes yes", "!!!!!!!!!!!!", "asdf asdf asdf asdf", "because"])("refuses %j as an explanation", (text) => expect(reasonProblem(text, "explanation")).not.toBeNull());
  it.each(["Agreed by the director.", "Ọga ti fọwọ́ sí i ní àná"])("accepts %j as an explanation", (text) => expect(reasonProblem(text, "explanation")).toBeNull());
  it("lets a rejection be shorter than an explanation", () => {
    expect(reasonProblem("Wrong price", "rejection")).toBeNull();
    expect(reasonProblem("Wrong price", "explanation")).not.toBeNull();
    expect(reasonProblem("no", "rejection")).not.toBeNull();
  });
});

describe("timelines", () => {
  it.each(["0 days", "-5 weeks", "8 to 2 weeks", "30 February 2027", "Finish 1 March, start 1 June", "asdf", "!!!", "12"])("refuses %j", (text) => expect(timelineProblem(text)).not.toBeNull());
  it.each(["", "8 weeks", "2-3 months", "8 weeks, starting in February", "Start 1 November, finish 1 February", "Finish by 30 June 2027", "ASAP", "ọ̀sẹ̀ mẹ́jọ"])("accepts %j", (text) => expect(timelineProblem(text)).toBeNull());
  it.each([["8 weeks", []], ["1 day", ["very_short"]], ["500 years", ["very_long"]], ["ASAP", ["not_measurable"]], ["Finish by 1 June 2020", ["past"]], ["Finish by 3 March", ["no_year"]], ["Finish by 03/04/2027", ["date_order"]]])(
    "asks about %j", (text, rules) => expect(timelineWarnings(text, "2027-01-01").map(({ rule }) => rule)).toEqual(rules));
});

describe("unusual prices", () => {
  const rules = (pricing: Intake["estimated_pricing"]) => priceWarnings(pricing).map(({ rule }) => rule);
  it("asks about tiny, enormous, made-up and very wide prices, and no others", () => {
    expect(rules(fixed(5_000_000))).toEqual([]);
    expect(rules(fixed(1))).toEqual(["very_low"]);
    expect(rules(fixed(0.01))).toEqual(["very_low"]);
    expect(rules(fixed(0, { min_minor: priceLimits.storageMaximum, max_minor: priceLimits.storageMaximum }))).toEqual(["near_maximum"]);
    expect(rules(fixed(1_234_567))).toEqual(["placeholder"]);
    expect(rules({ type: "range", currency: "NGN", min_minor: 100_000_000, max_minor: 2_000_000_000, note: "" })).toEqual(["broad_range"]);
  });
  it("asks about a note that disagrees with the price", () => {
    expect(rules(fixed(9_500_000, { note: "The client said 8,000,000." }))).toEqual(["note_amount"]);
    expect(rules(fixed(9_500_000, { note: "We do this pro bono." }))).toEqual(["note_free"]);
    expect(rules(fixed(9_500_000, { note: "Agreed at 9,500,000." }))).toEqual([]);
  });
  it("never refuses a price for being unusual", () =>
    expect(validateIntake({ client_name: "Amara", company_name: "3M", price_type: "fixed", currency: "NGN", price_min: "1" }, now)).toMatchObject({ ok: true, warnings: { price_min: expect.stringContaining("unusually low") } }));
});

describe("the form compared with a file", () => {
  it("finds a different budget, timeline and call date, with the words of the file", () => {
    expect(conflicts("Intro line.\nBudget: 8,000,000\nStaff list is private.")).toMatchObject([{ field: "price", formValue: "₦9,500,000", fileValue: "8,000,000", excerpt: "Budget: 8,000,000", file: { filename: "brief.txt" } }]);
    expect(conflicts("Timeline: 6 weeks")).toMatchObject([{ field: "proposed_timeline", formValue: "12 weeks", fileValue: "6 weeks" }]);
    expect(fields("Meeting held on 30 December 2026.")).toEqual(["date_of_call"]);
    expect(conflicts("Budget: USD 9,500,000")[0]!.message).toContain("USD");
  });
  it("finds work that only one side includes", () => {
    expect(fields("Scope: Website and mobile application", { project_scope: "A website only, for patients." })).toEqual(["project_scope"]);
    expect(fields("Appointment booking is not required.", { client_needs_summary: "Patients need appointment booking on the website." })).toEqual(["client_needs_summary"]);
    expect(fields("Staff training is required.", { project_scope: "A website for patients. Training is not included." })).toEqual(["project_scope"]);
  });
  it.each([
    "The warehouse ships 340 orders each week.", "Delivery costs ₦5,000 per order.", "They lose $20,000 a month.", "Budget: 9,500,000 naira", "Timeline: 3 months",
    "Drivers finish each delivery in 2 days.", "Next meeting: 15 January 2027", "Meeting held on 28 December 2026.", "Ẹ káàárọ̀, a fẹ́ ojú òpó wẹ́ẹ̀bù.",
  ])("does not treat %j as a disagreement", (text) => expect(fields(text)).toEqual([]));
  it("compares nothing with an empty field, and keeps each file apart", () => {
    expect(fields("Budget: 8,000,000", { estimated_pricing: { type: null, currency: null, min_minor: null, max_minor: null, note: "" } })).toEqual([]);
    expect(findFileConflicts(intake, [file("Budget: 8,000,000"), file("Budget: 7,000,000", "f2", "notes.txt")]).map((item) => item.file.filename)).toEqual(["brief.txt", "notes.txt"]);
  });
  it("shows only the words around a disagreement in a long sentence", () =>
    expect(conflicts(`${"private words ".repeat(60)} budget 8,000,000 ${"more private words ".repeat(60)}`)[0]!.excerpt.length).toBeLessThan(230));
});

describe("keeping and ending explanations", () => {
  const files = [file("Budget: 8,000,000")];
  const settle = (earlier: Flag[], changes: Partial<Intake> = {}, use = files, more = {}) => settleDetails({ intake: { ...intake, ...changes }, files: use, earlier, now, ...more });
  const explain = (flags: Flag[]) => flags.map((flag): Flag => ({ ...flag, status: "dismissed", reason: "The director agreed the new budget.", dismissed_name: "Sam", resolution: "form_kept" }));

  it("keeps an explanation while the form, the file and its words are the same", () => {
    const open = settle([]);
    expect(open).toMatchObject([{ kind: "conflict", section: "details", status: "open", blocking: true }]);
    expect(settle(explain(open))).toEqual(explain(open));
    expect(settle(explain(open), { goals_and_objectives: "Something else entirely." })).toEqual(explain(open));
  });
  it("opens it again when the value or the file changes, and drops it with the file", () => {
    const explained = explain(settle([]));
    expect(settle(explained, { estimated_pricing: fixed(9_600_000) })).toMatchObject([{ status: "open" }]);
    expect(settle(explained, {}, [file("Budget: 8,000,000\nA new line.")])).toMatchObject([{ status: "open" }]);
    expect(settle(explained, {}, [])).toEqual([]);
  });
  it("records a correction of the form, and keeps that record", () => {
    const earlier = settle([]);
    const after = { ...intake, estimated_pricing: fixed(8_000_000) };
    const fixedNow = settle(earlier, after);
    expect(fixedNow).toEqual([]);
    const record = recordCorrections(earlier, fixedNow, intake, after, files, { id: "u1", full_name: "Sam" }, now);
    expect(record).toMatchObject([{ status: "dismissed", blocking: false, resolution: "form_corrected", dismissed_name: "Sam", reason: expect.stringContaining("₦9,500,000") }]);
    expect(settle(record, after)).toEqual(record);
    expect(checksAreCurrent(after, files, record, now)).toBe(true);
  });
  it("notices when the files have changed since the checks were saved", () => {
    const saved = settle([]);
    expect(checksAreCurrent(intake, files, saved, now)).toBe(true);
    expect(checksAreCurrent(intake, [], saved, now)).toBe(false);
    expect(checksAreCurrent(intake, [...files, file("Timeline: 6 weeks", "f2")], saved, now)).toBe(false);
  });
  it("ends the explanation of an unusual timeline or price when it changes", () => {
    const explained = explain(settle([], { proposed_timeline: "ASAP" }, []));
    expect(explained).toMatchObject([{ kind: "timeline_check", detail: { rule: "not_measurable" } }]);
    expect(settle(explained, { proposed_timeline: "ASAP" }, [])[0]!.status).toBe("dismissed");
    expect(settle(explained, { proposed_timeline: "As soon as possible" }, [])[0]!.status).toBe("open");
  });
});

describe("disagreements that Claude reports", () => {
  const files = [file("The client would like patients to use their phones.")];
  const report = (changes = {}) => claudeFlags({ sources: [], conflicts: [{ details: "The file asks for phone use.", documents: ["doc1"], field: "project_scope", call_detail: "A website for patients", quote: "patients to use their phones", ...changes }] }, files, intake);

  it("links them to the file and shows only words that are really there", () => {
    expect(report()).toMatchObject([{ kind: "conflict", blocking: true, detail: { source: "claude", form_value: "A website for patients", excerpt: "patients to use their phones", files: [{ filename: "brief.txt" }] } }]);
    const invented = report({ call_detail: "A phone app was refused", quote: "Words that are in no file at all" })[0]!.detail!;
    expect(invented.form_value).toBe("");
    expect(invented).not.toHaveProperty("excerpt");
    expect(report({ documents: ["doc9"] })).toEqual([]);
  });
  it("stays until a person settles it, even if a later run says nothing", () => {
    const reported = report();
    expect(settleDetails({ intake, files, earlier: reported, now, wholeProposal: true })).toEqual(reported);
    expect(settleDetails({ intake, files: [], earlier: reported, now })).toEqual([]);
  });
  it("is asked again after the form is edited, and is dropped only if a new run no longer reports it", () => {
    const edited = { ...intake, project_scope: "A website and a phone app for patients." };
    const again = settleDetails({ intake: edited, files, earlier: report().map((flag) => ({ ...flag, status: "dismissed" as const })), now });
    expect(again).toMatchObject([{ status: "open", detail: { form_changed: true } }]);
    expect(checksAreCurrent(edited, files, again, now)).toBe(true);
    expect(settleDetails({ intake: edited, files, earlier: again, now, wholeProposal: true })).toEqual([]);
  });
});

describe("the last look before submission", () => {
  const sections = { introduction: "Thank you for the call.", timeline: "Proposed timeline: 12 weeks", pricing: "Proposed price: ₦9,500,000 (NGN)" };
  it("checks saved details, text and files again", () => {
    expect(submissionProblem({ intake, sections, flags: [] }, [], now)).toBeNull();
    expect(submissionProblem({ intake: { ...intake, company_name: "TBD" }, sections, flags: [] }, [], now)).toContain("placeholder");
    expect(submissionProblem({ intake: { ...intake, proposed_timeline: "0 days" }, sections, flags: [] }, [], now)).toContain("zero");
    expect(submissionProblem({ intake, sections: { ...sections, introduction: "asdfgh asdfgh asdfgh" }, flags: [] }, [], now)).toContain("repetitive");
    expect(submissionProblem({ intake, sections, flags: [] }, [file("Budget: 8,000,000")], now)).toContain("out of date");
    expect(savedProblems({ ...intake, date_of_call: "1926-12-28" }, now)).toMatchObject([{ field: "date_of_call" }]);
  });
  it("summarises the version with its explanations", () => {
    const flags = settleDetails({ intake, files: [file("Budget: 8,000,000")], earlier: [], now }).map((flag): Flag => ({ ...flag, status: "dismissed", reason: "Agreed on the phone.", dismissed_name: "Sam" }));
    expect(summarise(3, intake, flags, ["brief.txt"])).toMatchObject({ version: 3, client: "Amara Cole", warnings: [], files: ["brief.txt"], conflicts: [expect.stringMatching(/brief\.txt.*8,000,000.*Agreed on the phone/)] });
  });
});

describe("files and email addresses", () => {
  it("names a set of files whatever their order, and notices any change", () => {
    const rows = [{ id: "a", status: "ready", content_hash: "1" }, { id: "b", status: "failed", content_hash: null }];
    expect(fingerprintOf(rows)).toBe(fingerprintOf([...rows].reverse()));
    expect(fingerprintOf(rows)).not.toBe(fingerprintOf([rows[0]!]));
    expect(fingerprintOf(rows)).not.toBe(fingerprintOf([rows[0]!, { ...rows[1]!, status: "ready" }]));
  });
  it("suggests a correction for common mistakes only, and never changes the address", () => {
    expect(emailSuggestion("amara@gmial.com")).toBe("amara@gmail.com");
    for (const fine of ["amara@gmail.com", "amara@harbour-clinic.ng", "amara@mail.co", "constructor@constructor", ""]) expect(emailSuggestion(fine)).toBeNull();
    const result = validateIntake({ client_name: "Amara", company_name: "3M", client_email: "amara@gmial.com" }, now);
    expect(result).toMatchObject({ ok: true, intake: { client_email: "amara@gmial.com" }, warnings: { client_email: expect.stringContaining("gmail.com") } });
  });
});

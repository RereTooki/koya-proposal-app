import { describe, expect, it } from "vitest";
import { detailProblems, hasUsableText, looksLikeJunk } from "@/lib/intake/quality";
import { validateIntake } from "@/lib/intake/validate";
import { extractMaterial } from "@/lib/materials/extract";
import { failureReasons } from "@/lib/materials/limits";
import { sentences, unusable, usableNeeds, usableScopes } from "../fixtures/descriptions";
import { docx, pdf, text } from "../fixtures/files";

const good = { client_needs_summary: "Orders are tracked by hand.", project_scope: "An order tracking portal.", goals_and_objectives: "", recommended_services: "" };
const fields = (changes: object) => detailProblems({ ...good, ...changes }).map((problem) => problem.field);

describe("details that Claude may be asked to write from", () => {
  it.each(unusable)("refuses %s as the needs and as the scope", (_name, value) => {
    expect(fields({ client_needs_summary: value })).toEqual(["client_needs_summary"]);
    expect(fields({ project_scope: value })).toEqual(["project_scope"]);
  });
  it.each(usableNeeds)("accepts needs: %s", (_name, value) => expect(fields({ client_needs_summary: value })).toEqual([]));
  it.each(usableScopes)("accepts scope: %s", (_name, value) => expect(fields({ project_scope: value })).toEqual([]));

  it("counts words and distinct useful terms at the exact minimum", () => {
    expect(fields({ client_needs_summary: "Phones ring, bookings vanish" })).toEqual(["client_needs_summary"]);
    expect(fields({ client_needs_summary: "Phones ring and bookings vanish" })).toEqual([]);
    expect(fields({ client_needs_summary: "They need the booking website" })).toEqual(["client_needs_summary"]);
    expect(fields({ project_scope: "Booking portal" })).toEqual(["project_scope"]);
    expect(fields({ project_scope: "A booking portal" })).toEqual([]);
    expect(fields({ project_scope: "booking, Booking, BOOKING" })).toEqual(["project_scope"]);
  });

  it("lets the optional fields be blank or short, but not junk", () => {
    for (const field of ["goals_and_objectives", "recommended_services"]) {
      for (const fine of ["", "  ", "Training", "N/A", "Faster orders", "SEO", "Ìdánilẹ́kọ̀ọ́"]) expect(fields({ [field]: fine }), fine).toEqual([]);
      for (const bad of ["asdfghjkl qwerty", "!!!!", "good good good good", "xxxxxxxx"]) expect(fields({ [field]: bad }), bad).toEqual([field]);
    }
  });

  it("does not take ordinary or unfamiliar words for keyboard mashing", () => {
    for (const word of ["rhythm", "strengths", "Knightsbridge", "Hirschsprung", "QWERTY keyboards", "property", "powertrain", "TYPO3", "HTTPS", "XHTML", "Mbappé", "Ngozi", "Nnamdi", "Mwangi", "Szczecin", "zzz", "Wert", "OAuth2", "k8s", "₦100,000", "100000 units"]) {
      expect(looksLikeJunk(word), word).toBe(false);
    }
  });

  it("does not count common words in long writing as repetition", () => expect(looksLikeJunk(sentences(5000))).toBe(false));

  it("says what to do about each problem", () => {
    const problems = detailProblems({ client_needs_summary: "website", project_scope: "portal", goals_and_objectives: "!!!", recommended_services: "" });
    expect(problems.map((problem) => problem.message)).toEqual([
      expect.stringMatching(/^Please provide more detail about the client's needs\. Describe the problem the client wants to solve.*5 words/),
      expect.stringMatching(/^The project scope is too short\. Add the main work or services expected.*3 words/),
      "This text appears repetitive or incomplete. Please review it before generating the proposal.",
    ]);
  });

  it("keeps the maximum lengths, and a weak draft can still be saved", () => {
    const form = (project_scope: string) => validateIntake({ client_name: "Amara", company_name: "Harbour", project_scope });
    expect(form(sentences(5000)).ok).toBe(true);
    expect(form(sentences(5001)).ok).toBe(false);
    expect(fields({ project_scope: sentences(5001) })).toEqual(["project_scope"]);
    for (const [name, value] of unusable) expect(form(value).ok, name).toBe(true);
  });
});

describe("supporting files without usable words", { timeout: 30_000 }, () => {
  it("refuses a file holding only a full stop, marks, digits or junk", async () => {
    for (const value of [".", "!!! ??? ...", "12 34 56", "x", "xxxxxxxxxxxx", "asdfghjkl qwerty"]) {
      expect(hasUsableText(value), value).toBe(false);
      for (const [type, bytes] of [["txt", text(value)], ["md", text(value)], ["docx", docx([value])]] as const) {
        expect(await extractMaterial(bytes, type), `${type} ${value}`).toEqual({ ok: false, reason: "no_words" });
      }
    }
    expect(await extractMaterial(await pdf(["asdfghjkl qwertyuiop asdfghjkl"]), "pdf")).toEqual({ ok: false, reason: "no_words" });
    expect(failureReasons.no_words).toContain("not given to Claude");
  });
  it("still reads a short real one", async () => {
    for (const value of ["CRM", "12 staff", "VAT: 7.5%", "Ṣe é", "The team has 12 staff.", "预约"]) expect(await extractMaterial(text(value), "txt"), value).toEqual({ ok: true, text: value });
  });
});

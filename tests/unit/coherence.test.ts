import { describe, expect, it } from "vitest";
import { isUnsayable, looksIncoherent } from "@/lib/intake/coherence";
import { detailProblems } from "@/lib/intake/quality";
import { reasonProblem } from "@/lib/intake/reasons";
import { isShortened } from "@/lib/intake/words";
import { gibberish, meaningful, placeholders, vague, wordSalad } from "../fixtures/meaning";

const good = { client_needs_summary: "Orders are tracked by hand.", project_scope: "An order tracking portal.", goals_and_objectives: "", recommended_services: "" };
const problems = (changes: object) => detailProblems({ ...good, ...changes });

describe("free signs of text that means nothing", () => {
  it.each(gibberish)("refuses %s in every field", (_name, value) => {
    for (const field of Object.keys(good)) expect(problems({ [field]: value }).map((problem) => problem.field), field).toEqual([field]);
  });
  it.each(meaningful)("never refuses %s", (_name, value) => {
    expect(looksIncoherent(value)).toBe(false);
    for (const field of Object.keys(good)) expect(problems({ [field]: value }), field).toEqual([]);
  });
  it.each(placeholders)("asks for the details instead of the placeholder: %s", (value) => {
    for (const field of ["client_needs_summary", "project_scope"]) expect(problems({ [field]: value }).map((problem) => problem.field), field).toEqual([field]);
  });
  it("does not take a real sentence that mentions an attachment for a placeholder", () => {
    for (const value of ["See attached list of 40 branches that need a booking portal", "As discussed, orders are missed and the clinic needs online booking", "Details of each patient visit are lost between two branches"]) {
      expect(problems({ client_needs_summary: value, project_scope: value }), value).toEqual([]);
    }
  });
  it("asks for more when the text is real but very short", () => {
    for (const value of vague) expect(problems({ client_needs_summary: value })[0]?.message, value).toContain("Please provide more detail");
  });
  it("counts no meaning in filler words typed in a required field", () => {
    for (const field of ["client_needs_summary", "project_scope"]) expect(problems({ [field]: "blah blah blah project blah" }).map((problem) => problem.field)).toEqual([field]);
  });
  it("knows shortened business words from random letters", () => {
    for (const word of ["dlvry", "cstmrs", "rcpts", "trkng", "stmts", "cmplnts"]) expect(isShortened(word), word).toBe(true);
    for (const word of ["sasffsa", "msfns", "smhae", "lgjsda", "jhgd", "fdsg", "zxcv", "sdkfjh"]) expect(isShortened(word), word).toBe(false);
  });
  it("cannot judge word salad, which is left to the check of meaning", () => {
    for (const value of wordSalad) expect(problems({ client_needs_summary: value }), value).toEqual([]);
  });
  it("names the problem in words a salesperson can act on", () => {
    expect(problems({ client_needs_summary: gibberish[0]![1] })[0]!.message).toBe("These details do not appear to describe a clear business requirement. Please explain the client's problem and what they need.");
  });
  it("does not judge names, acronyms, codes or accented words one by one", () => {
    for (const word of ["Hirschsprung", "Szczecin", "Nkechinyere", "strengths", "https", "OAuth2", "HRMS", "Ọgbọ́nna", "gRPC"]) expect(isUnsayable(word), word).toBe(false);
  });
  it("refuses a gibberish explanation as well", () => {
    expect(reasonProblem("sasffsa msfns wesfa smhae lgjsda", "explanation")).not.toBeNull();
    expect(reasonProblem("Agreed with Ngozi on the call.", "explanation")).toBeNull();
  });
});

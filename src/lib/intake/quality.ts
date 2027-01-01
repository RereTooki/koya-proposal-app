// Is there enough to write from? Plain rules, no AI, run before any paid request. Safe to use in the browser.
// They measure the shape of the text. They cannot prove that it makes sense.
import { cleanText, limits, type Intake } from "./validate";
import { isTerm, looksLikeJunk, wordsOf } from "./words";

export { hasUsableText, looksLikeJunk } from "./words";

const narrative = ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"] as const;
export type NarrativeField = (typeof narrative)[number];
export type DetailProblem = { field: NarrativeField; message: string };

/** The least that the two required fields must say. The others may be left blank. */
export const minimums = {
  client_needs_summary: { words: 5, terms: 3 },
  project_scope: { words: 3, terms: 2 },
} as const;

const tooLittle = {
  client_needs_summary: `Please provide more detail about the client's needs. Describe the problem the client wants to solve, in at least ${minimums.client_needs_summary.words} words, and be specific.`,
  project_scope: `The project scope is too short. Add the main work or services expected, in at least ${minimums.project_scope.words} words, and be specific.`,
} as const;
const junk = "This text appears repetitive or incomplete. Please review it before generating the proposal.";

/** What must be put right before Claude may be asked to write. The server decides; the page shows the same answer. */
export function detailProblems(intake: Pick<Intake, NarrativeField>): DetailProblem[] {
  return narrative.flatMap((field): DetailProblem[] => {
    const text = cleanText(intake[field]);
    const minimum = field === "client_needs_summary" || field === "project_scope" ? { ...minimums[field], message: tooLittle[field] } : null;
    if (!text) return minimum ? [{ field, message: minimum.message }] : [];
    if (text.length > limits[field]) return [{ field, message: `Keep this to ${limits[field].toLocaleString("en-GB")} characters or fewer.` }];
    if (looksLikeJunk(text)) return [{ field, message: junk }];
    const words = wordsOf(text);
    const terms = new Set(words.filter(isTerm).map((word) => word.toLowerCase())).size;
    return minimum && (words.length < minimum.words || terms < minimum.terms) ? [{ field, message: minimum.message }] : [];
  });
}

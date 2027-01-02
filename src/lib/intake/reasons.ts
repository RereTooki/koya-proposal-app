// Explanations that people write for a colleague to read. They must say something.
// Safe to use in the browser.
import { looksIncoherent } from "./coherence";
import { isTerm, looksLikeJunk, wordsOf } from "./words";
import { cleanText } from "./validate";

export type ReasonUse = "explanation" | "rejection" | "withdrawal" | "note";

/** Each use has its own minimum: a rejection can be brief, a reason for an exception cannot. */
export const reasonRules: Record<ReasonUse, { words: number; characters: number; max: number; ask: string }> = {
  explanation: { words: 3, characters: 10, max: 1000, ask: "Explain this in a short sentence, such as who agreed it and why." },
  rejection: { words: 2, characters: 8, max: 2000, ask: "Say what has to change, in a few words, so that the salesperson can correct it." },
  withdrawal: { words: 3, characters: 10, max: 1000, ask: "Say why the approval is being withdrawn, in a short sentence." },
  note: { words: 3, characters: 10, max: 500, ask: "Say what the email provider's records show, in a short sentence." },
};

// Agreement or refusal on its own explains nothing.
const empty = new Set("ok okay k fine yes yeah yep no nope done sure good right correct agreed approved rejected confirmed checked because reason comment explanation nothing whatever idk n/a".split(" "));

/** Why the text is not enough, or null when it can be used. */
export function reasonProblem(value: string, use: ReasonUse): string | null {
  const text = cleanText(value);
  const rule = reasonRules[use];
  if (text.length > rule.max) return `Keep this to ${rule.max.toLocaleString("en-GB")} characters or fewer.`;
  const words = wordsOf(text);
  const useful = words.filter((word) => isTerm(word) && !empty.has(word.toLowerCase()));
  // Languages written without spaces put more into fewer characters. The database asks 10 of every reason but this one.
  const short = text.length < rule.characters && (use !== "rejection" || !/[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/.test(text));
  return short || words.length < rule.words || useful.length === 0 || looksLikeJunk(text) || looksIncoherent(text) ? rule.ask : null;
}

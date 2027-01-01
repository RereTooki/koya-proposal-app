// Client and company names. Names are unpredictable, so only what is plainly not a name is refused.
// Anything merely unusual is accepted and needs a written explanation before submission.
// Safe to use in the browser.
import { isKeyRun, plain, wordsOf } from "./words";

const placeholders = new Set([
  "client name", "company name", "customer name", "business name", "contact name", "full name", "your name", "your company", "insert name", "enter name", "name",
  "client", "company", "customer", "tbd", "tbc", "n a", "null", "undefined", "unknown", "not known", "not provided", "not applicable", "to be confirmed", "to be decided", "placeholder",
]);
/** Could be real, but is much more often left over from testing or from an empty field. */
const doubtful = new Set(["na", "none", "nil", "test", "testing", "test client", "test company", "example", "example client", "example company", "sample", "sample company", "demo", "demo company", "dummy", "foo", "bar", "abc", "abcd", "xyz", "john doe", "jane doe"]);

const simple = (text: string) => plain(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Why this cannot be saved as a name, or null. An empty name is reported elsewhere. */
export function nameProblem(text: string, label: string): string | null {
  const what = label.toLowerCase();
  if (!/[\p{L}\p{N}]/u.test(text)) return `${label} cannot be only punctuation or symbols.`;
  if (!/\p{L}/u.test(text)) return `${label} cannot be only numbers. Enter the name as it is written by the client.`;
  // "NA" alone may be somebody's initials, but "N/A" is not.
  if (placeholders.has(simple(text))) return `“${text}” is a placeholder. Enter the real ${what}.`;
  if (wordsOf(text).every(isKeyRun)) return `This looks like random typing. Enter the real ${what}.`;
  return null;
}

/** Why this name needs a second look, or null. */
export function nameWarning(text: string, label: string): string | null {
  const words = wordsOf(text);
  if (doubtful.has(simple(text))) return `“${text}” is often a test or placeholder value. Explain why it is the real ${label.toLowerCase()}, or correct it.`;
  if (words.some(isKeyRun)) return `Part of “${text}” looks like random typing. Explain why it is right, or correct it.`;
  if (words.length === 1 && /^[a-z]$/i.test(words[0]!)) return `“${text}” is a single letter. Explain why it is the real ${label.toLowerCase()}, or correct it.`;
  return null;
}

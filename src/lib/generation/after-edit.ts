import type { Intake } from "@/lib/intake/validate";
import { termsAfterEdit } from "@/lib/intake/terms";
import { checkCommitments, type Flag } from "./commitments";
import { appParts, buildTerms, writeAppParts, type Term } from "./sections";

type Saved = { sections: Record<string, string>; commercial_terms: Term[]; flags: unknown };

/**
 * The text to keep when the call details are edited. A Timeline or Pricing text that this app
 * wrote is rewritten from the new details, so it never states an old price or date. Any other
 * text is left exactly as it was.
 */
export function afterDetailsEdit(saved: Saved, before: Intake, after: Intake) {
  const old = writeAppParts(before);
  const written = appParts.filter((part) => saved.sections[part] === old[part]);
  if (written.length === 0) {
    return { sections: saved.sections, terms: termsAfterEdit(saved.commercial_terms, before, after), flags: saved.flags };
  }
  const now = writeAppParts(after);
  const sections = { ...saved.sections, ...Object.fromEntries(written.map((part) => [part, now[part]])) };
  return { sections, terms: buildTerms(after, saved.commercial_terms), flags: checkCommitments(sections, after) as Flag[] };
}

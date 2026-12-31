import type { Intake } from "@/lib/intake/validate";
import { termsAfterEdit } from "@/lib/intake/terms";
import type { Flag } from "./commitments";
import { recheckFlags } from "./recheck";
import { appParts, buildTerms, writeAppParts, type Term } from "./sections";

type Saved = { sections: Record<string, string>; commercial_terms: Term[]; flags: unknown };

/**
 * The text to keep when the call details are edited. A Timeline or Pricing text that this app
 * wrote is rewritten from the new details, so it never states an old price or date. Any other
 * text is left exactly as it was, and every section is checked again.
 */
export function afterDetailsEdit(saved: Saved, before: Intake, after: Intake) {
  const old = writeAppParts(before);
  const now = writeAppParts(after);
  const written = appParts.filter((part) => saved.sections[part] === old[part]);
  const sections = { ...saved.sections, ...Object.fromEntries(written.map((part) => [part, now[part]])) };
  return {
    sections,
    terms: written.length > 0 ? buildTerms(after, saved.commercial_terms) : termsAfterEdit(saved.commercial_terms, before, after),
    flags: recheckFlags({ sections: saved.sections, flags: (saved.flags ?? []) as Flag[], intake: before }, { sections, intake: after }),
  };
}

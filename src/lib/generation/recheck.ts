import { isDeepStrictEqual } from "node:util";
import type { Intake } from "@/lib/intake/validate";
import { checkCommitments, type Flag } from "./commitments";
import { recordedValues, type Sections } from "./sections";

type Texts = Partial<Sections> | Record<string, string>;
type State = { sections: Texts; intake: Intake };

/**
 * Checks every section again after a change, keeping what a person already decided.
 *
 *   * In a section whose words changed, everything is judged afresh and old reasons are dropped.
 *   * In a section whose words are the same, a person's dismissal stays with its reason.
 *     Whether the other flags block follows the call details as they are now: supporting a
 *     claim turns it into a note, and removing the support blocks it again. Earlier versions
 *     keep what they said.
 *   * A reason was given for the price and timeline of that moment, so if either value changes,
 *     every dismissed flag that still applies is opened again.
 */
export function recheckFlags(before: State & { flags: Flag[] }, after: State): Flag[] {
  const sameTerms = isDeepStrictEqual(recordedValues(before.intake), recordedValues(after.intake));
  const earlier = new Map(before.flags.map((flag) => [flag.id, flag]));
  const text = (sections: Texts, part: string) => (sections as Record<string, string>)[part];
  return checkCommitments(after.sections as Partial<Sections>, after.intake).map((flag) => {
    const old = earlier.get(flag.id);
    const kept = old?.status === "dismissed" && sameTerms && text(before.sections, flag.section) === text(after.sections, flag.section);
    return kept ? old : flag;
  });
}

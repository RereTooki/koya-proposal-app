import type { Intake } from "./validate";

type Term = Record<string, unknown>;

/**
 * A confirmed price or timeline no longer counts once its details are edited, because the
 * confirmation was for the old value. It must be confirmed again before submission.
 */
export function termsAfterEdit<T extends Term>(terms: T[], before: Intake, after: Intake): T[] {
  const price = ({ estimated_pricing: { type, currency, min_minor, max_minor } }: Intake) => JSON.stringify([type, currency, min_minor, max_minor]);
  const changed = { price: price(before) !== price(after), duration: before.proposed_timeline !== after.proposed_timeline };
  return terms.map((term) => (term.status === "confirmed" && changed[term.type as keyof typeof changed] ? { ...term, status: "unresolved" } : term));
}

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { formatMoney } from "@/lib/intake/money";
import type { StoredIntake } from "@/lib/intake/stored";

/** Written by Claude. Proposed Solution is two parts: the scope and the approach. */
export const claudeParts = ["introduction", "project_scope", "recommended_approach", "deliverables", "next_steps"] as const;
/** Written by this app, so a price or date can never be changed by a model. */
export const appParts = ["timeline", "pricing"] as const;

export type ClaudePart = (typeof claudeParts)[number];
export type Part = ClaudePart | (typeof appParts)[number];
export type ClaudeText = Record<ClaudePart, string>;
export type Sections = Record<Part, string>;
export type Term = { id: string; type: string; status: string; value: Record<string, unknown> };

export const TO_BE_CONFIRMED = "To be confirmed.";

/** A price counts only when nothing about it is unknown. */
function recordedPrice({ estimated_pricing: { type, currency, min_minor, max_minor } }: StoredIntake) {
  return type && currency && min_minor !== null && max_minor !== null ? { currency, min_minor, max_minor } : null;
}

/** The recorded values, word for word. The pricing note is internal, so it is never used. */
export function writeAppParts(intake: StoredIntake): Pick<Sections, "timeline" | "pricing"> {
  const price = recordedPrice(intake);
  const show = (minor: number) => formatMoney(minor, price!.currency);
  return {
    timeline: intake.proposed_timeline ? `Proposed timeline: ${intake.proposed_timeline}` : TO_BE_CONFIRMED,
    pricing: !price ? TO_BE_CONFIRMED
      : price.min_minor === price.max_minor ? `Proposed price: ${show(price.min_minor)} (${price.currency})`
      : `Estimated price: ${show(price.min_minor)} to ${show(price.max_minor)} (${price.currency})`,
  };
}

/** The price and timeline as terms. One stays confirmed only if that exact value was confirmed. */
export function buildTerms(intake: StoredIntake, existing: Term[]): Term[] {
  const terms: Omit<Term, "status">[] = [];
  const price = recordedPrice(intake);
  if (price) terms.push({ id: "price", type: "price", value: price });
  if (intake.proposed_timeline) terms.push({ id: "timeline", type: "duration", value: { text: intake.proposed_timeline } });
  return terms.map((term) => ({
    ...term,
    status: existing.some((old) => old.type === term.type && old.status === "confirmed" && isDeepStrictEqual(old.value, term.value)) ? "confirmed" : "unresolved",
  }));
}

export const hashText = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

// A price that is allowed but unusual. Nothing here refuses a price: a person explains it before
// submission. Safe to use in the browser.
import { readAmounts } from "./amounts";
import { formatMoney, type Currency } from "./money";
import type { Pricing } from "./validate";

/** Change these to make the warnings stricter or looser. Amounts are in whole units of the currency. */
export const priceLimits = {
  /** Below this, a project price is probably a mistake or a test value. */
  low: { NGN: 1000, USD: 10, GBP: 10, EUR: 10 } satisfies Record<Currency, number>,
  /** The largest amount the database can keep, in kobo, cents or pence. */
  storageMaximum: 999_999_999_999_999,
  /** At or above this share of the maximum, the amount is almost certainly a mistake. */
  nearMaximum: 0.9,
  /** A highest price this many times the lowest says little about the price. */
  broadRange: 10,
};

export type PriceWarning = { rule: string; message: string };

/** 12345, 1234567, 111111, 9999999: typed to fill the field. 99,999 and 50,000 are ordinary prices. */
function looksMadeUp(minor: number): boolean {
  if (minor % 100 !== 0) return false;
  const digits = String(minor / 100);
  return (digits.length >= 5 && "1234567890123".startsWith(digits)) || (digits.length >= 5 && "9876543210".startsWith(digits)) || (digits.length >= 6 && /^(\d)\1+$/.test(digits));
}

export function priceWarnings({ type, currency, min_minor: low, max_minor: high, note }: Pricing): PriceWarning[] {
  if (!currency || low === null) return [];
  const warnings: PriceWarning[] = [];
  const add = (rule: string, message: string) => warnings.push({ rule, message });
  const show = (minor: number) => formatMoney(minor, currency);
  const top = high ?? low;
  if (low < priceLimits.low[currency] * 100) add("very_low", `${show(low)} is unusually low for a project. Explain why it is right, or correct it.`);
  if (top >= priceLimits.storageMaximum * priceLimits.nearMaximum) add("near_maximum", `${show(top)} is at or near the largest amount this app can hold. Explain why it is right, or correct it.`);
  const madeUp = [...new Set([low, top])].find(looksMadeUp);
  if (madeUp !== undefined) add("placeholder", `${show(madeUp)} looks like a placeholder. Explain why it is right, or correct it.`);
  if (type === "range" && top / low >= priceLimits.broadRange) add("broad_range", `The range ${show(low)} to ${show(top)} is very wide. Explain it, or narrow it.`);

  const other = readAmounts(note).find((amount) => (amount.currency !== null && amount.currency !== currency) || amount.minor < low || amount.minor > top);
  if (other) add("note_amount", `The pricing note mentions ${other.text}, which is not the price recorded (${low === top ? show(low) : `${show(low)} to ${show(top)}`}). Explain the difference, or correct one of them.`);
  else if (/\b(?:free of charge|no charge|pro bono|at no cost|for free)\b/iu.test(note)) add("note_free", "The pricing note says that the work is free, but a price is recorded. Explain the difference, or correct one of them.");
  return warnings;
}

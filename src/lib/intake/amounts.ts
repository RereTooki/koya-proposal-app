// Amounts of money written in ordinary words. Safe to use in the browser.
import type { Currency } from "./money";
import { digits, number, scale, scales, toNumber } from "./numbers";

/** The currency is null when the words do not say. */
export type Amount = { text: string; start: number; end: number; currency: Currency | null; minor: number };

const names: [RegExp, Currency][] = [[/₦|ngn|naira|^n(?=\s*\d)/i, "NGN"], [/£|gbp|pounds?|sterling/i, "GBP"], [/€|eur/i, "EUR"], [/\$|usd|dollar/i, "USD"]];
const flags = "giu";
const patterns = [
  new RegExp(`(?:[₦$£€]|\\b(?:NGN|USD|GBP|EUR)|\\bN(?=\\s?\\d))\\s*(?<value>${digits})(?<scale>${scale})`, flags),
  new RegExp(`(?<![\\p{L}\\d.,])(?<value>${number})(?<scale>${scale})\\s*(?:naira|(?:US )?dollars?|pounds?(?: sterling)?|euros?|NGN|USD|GBP|EUR)\\b`, flags),
  // Without a currency, only something that is plainly a sum: 8,000,000 or 8000000 or 8 million.
  new RegExp(`(?<![\\p{L}\\d.,/-])(?:(?<value>\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{5,}(?:\\.\\d+)?)(?<scale>${scale}))(?![\\d/-])`, flags),
  new RegExp(`(?<![\\p{L}\\d.,])(?<value>${number})(?<scale>\\s*(?:thousand|million|billion|bn|k|m)\\b)`, flags),
];

export function readAmounts(text: string): Amount[] {
  const found: Amount[] = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const range = { start: match.index, end: match.index + match[0].length };
      if (found.some((item) => item.start < range.end && range.start < item.end)) continue;
      const times = scales[match.groups!.scale?.trim().toLowerCase() ?? ""] ?? 1;
      const minor = Math.round(toNumber(match.groups!.value!) * times * 100);
      if (Number.isSafeInteger(minor)) found.push({ text: match[0].trim(), ...range, currency: names.find(([name]) => name.test(match[0]))?.[1] ?? null, minor });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

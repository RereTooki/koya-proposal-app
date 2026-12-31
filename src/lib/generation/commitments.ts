import type { StoredIntake } from "@/lib/intake/stored";
import { hashText, type Part, type Sections } from "./sections";

/**
 * Finds promises in proposal text and compares them with the recorded call details.
 *
 * This detects patterns. It does not prove that a sentence is true, and it can miss a promise
 * worded in an unusual way, so a person must still read the text.
 */
export type CommitmentKind = "money" | "percentage" | "discount" | "date" | "duration" | "delivery" | "guarantee";
export type Flag = {
  id: string; kind: CommitmentKind; section: Part; text: string;
  /** False when the call details mention it outside the price and timeline. Worth a look, but not invented. */
  blocking: boolean;
  status: "open";
};
type Found = { kind: CommitmentKind; key: string; text: string };

const units = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const small = `(?:(?:${tens.slice(2).join("|")})(?:[ -](?:${units.slice(1, 10).join("|")}))?|${[...units].reverse().join("|")}|an?(?= (?:hundred|thousand|million|billion)))`;
const words = `(?:${small}(?:[ -](?:hundred|thousand|million|billion))*)`;
const digits = String.raw`\d[\d,]*(?:\.\d+)?`;
const number = `(?:${digits}|${words})`;
const scale = String.raw`(?:\s*(?:thousand|million|billion|bn|k|m)\b)?`;
const scales: Record<string, number> = { hundred: 1e2, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9 };
const months = "January|February|March|April|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec";
const anyMonth = `(?:May|${months})`;
const day = String.raw`\d{1,2}(?:st|nd|rd|th)?`;

const currencyNames: [RegExp, string][] = [[/₦|ngn|naira|kobo|^n/i, "NGN"], [/£|gbp|pound|sterling|pence/i, "GBP"], [/€|eur/i, "EUR"], [/\$|usd|dollar|cent/i, "USD"]];

function toNumber(text: string): number {
  if (/^\d/.test(text)) return Number(text.replaceAll(",", ""));
  let total = 0;
  for (const word of text.toLowerCase().split(/[ -]/)) {
    if (word in scales) total = (total || 1) * scales[word]!;
    else total += word === "a" || word === "an" ? 1 : Math.max(units.indexOf(word), 0) + Math.max(tens.indexOf(word), 0) * 10;
  }
  return total;
}

function moneyKey(text: string): string {
  const currency = currencyNames.find(([name]) => name.test(text))?.[1] ?? "?";
  const amount = new RegExp(number, "i").exec(text.replace(/^\s*(?:₦|\$|£|€|NGN|USD|GBP|EUR|N)\s*/i, ""))?.[0] ?? "0";
  const suffix = new RegExp(String.raw`${amount.replace(/[.]/g, "\\.")}\s*(thousand|million|billion|bn|k|m)\b`, "i").exec(text)?.[1]?.toLowerCase();
  return `${currency}:${Math.round(toNumber(amount) * (suffix ? scales[suffix]! : 1) * 100)}`;
}

const lower = (text: string) => text.toLowerCase().replace(/\s+/g, " ");
const flags = "giu";

const detectors: { kind: CommitmentKind; pattern: RegExp; key: (text: string) => string }[] = [
  { kind: "money", pattern: new RegExp(`(?:[₦$£€]|\\b(?:NGN|USD|GBP|EUR)|\\bN(?=\\d))\\s*${digits}${scale}`, flags), key: moneyKey },
  { kind: "money", pattern: new RegExp(`(?<![\\p{L}\\d.,])${number}${scale}\\s*(?:naira|kobo|(?:US )?dollars?|cents|pounds?(?: sterling)?|pence|euros?|NGN|USD|GBP|EUR)\\b`, flags), key: moneyKey },
  { kind: "percentage", pattern: new RegExp(`(?<![\\p{L}\\d.,])${number}\\s*(?:%|per ?cent\\b|percent\\b)`, flags), key: (text) => String(toNumber(new RegExp(`^${number}`, "i").exec(text)![0])) },
  { kind: "discount", pattern: /\b(?:discount\w*|rebates?|refund\w*|money[- ]back|waiv(?:e|ed|er|ing)|complimentary|free of charge|(?:at|for) no (?:extra|additional|further)? ?(?:cost|charge)|free (?:trial|support|training|maintenance|hosting|upgrades?|updates?|months?|weeks?|work|consultation)|half[- ]price|special (?:offer|rate|price))\b/giu, key: lower },
  { kind: "guarantee", pattern: /\b(?:guarant\w*|warrant(?:y|ies|s|ed)|promis(?:e|es|ed|ing)|risk[- ]free|no[- ]risk|zero[- ]downtime|service[- ]level|SLAs?|24\/7|round the clock|indemni\w*|liabilit\w*|penalt(?:y|ies))\b/giu, key: lower },
  { kind: "delivery", pattern: /\b(?:on time|on schedule|ahead of schedule|on budget|within budget|immediately|straight ?away|right away|without delay|as soon as possible|same[- ]day|next[- ]day|overnight)\b/giu, key: lower },
  { kind: "duration", pattern: new RegExp(`(?<![\\p{L}\\d.,])${number}(?:[\\s-]*(?:-|–|—|to|or)[\\s-]*${number})?[\\s-]*(?:(?:business|working|calendar|full)[\\s-]+)?(?:minute|hour|day|week|fortnight|month|quarter|year|sprint)s?\\b`, flags), key: durationKey },
  // "Twice a week" is not a promise, but "within a week" is.
  { kind: "duration", pattern: /\b(?:within|in|after|under|takes?) an? (?:single )?(?:minute|hour|day|week|fortnight|month|quarter|year|sprint)\b/giu, key: (text) => `1 ${text.split(" ").at(-1)!.toLowerCase()}` },
  // "May" is also an ordinary word, so it counts only next to a number.
  { kind: "date", pattern: new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4}|${day}(?: of)? ${anyMonth}\\b(?:,? \\d{4})?|${anyMonth} (?:\\d{4}|${day})\\b(?:,? \\d{4})?|Q[1-4](?: \\d{4})?\\b|(?:first|second|third|fourth) quarter)`, "gu"), key: dateKey },
  { kind: "date", pattern: new RegExp(`\\b(?:${months})\\b`, "gu"), key: dateKey },
  { kind: "date", pattern: /\b(?:by|before|on|until|from|next|this|starting)\s+(?:the\s+)?(?:end of\s+(?:the\s+|this\s+|next\s+)?)?(?:next\s+|this\s+)?(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|week|month|quarter|year|tomorrow|Christmas|Easter|New Year)\b/giu, key: lower },
];

function durationKey(text: string): string {
  const amounts = [...text.matchAll(new RegExp(number, "gi"))].map((match) => toNumber(match[0]));
  const unit = /(minute|hour|day|week|fortnight|month|quarter|year|sprint)s?$/i.exec(text)![1]!.toLowerCase();
  return `${amounts.slice(0, 2).join("-")} ${/business|working/i.test(text) ? "working " : ""}${unit}`;
}

function dateKey(text: string): string {
  const month = new RegExp(anyMonth).exec(text)?.[0].slice(0, 3).toLowerCase();
  if (!month) return lower(text);
  const year = /\b\d{4}\b/.exec(text)?.[0] ?? "";
  const date = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(text.replace(year || "\0", ""))?.[1] ?? "";
  return [date && String(Number(date)), month, year].filter(Boolean).join(" ");
}

/** Full-width digits, unusual spaces and invisible characters must not hide a promise. */
const plain = (text: string) => text.normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").replace(/[^\S\n]+/g, " ");

export function findCommitments(text: string): Found[] {
  const found: (Found & { start: number; end: number })[] = [];
  for (const { kind, pattern, key } of detectors) {
    for (const match of plain(text).matchAll(pattern)) {
      const range = { start: match.index, end: match.index + match[0].length };
      // A date inside a longer date that was already found is the same promise.
      if (found.some((item) => item.kind === kind && item.start <= range.start && item.end >= range.end)) continue;
      found.push({ kind, key: key(match[0]), text: match[0].trim(), ...range });
    }
  }
  return found.map(({ kind, key, text: words }) => ({ kind, key, text: words }));
}

const keysIn = (texts: string[]) => new Set(texts.flatMap(findCommitments).map(({ kind, key }) => `${kind}:${key}`));

/** One flag for each different promise in each section that the recorded price and timeline do not support. */
export function checkCommitments(sections: Partial<Sections>, intake: StoredIntake): Flag[] {
  const { currency, min_minor, max_minor } = intake.estimated_pricing;
  const agreed = keysIn([intake.proposed_timeline]);
  if (currency) for (const amount of [min_minor, max_minor]) if (amount !== null) agreed.add(`money:${currency}:${amount}`);
  // The pricing note is internal, so it cannot support a promise to the client.
  const mentioned = keysIn([intake.client_name, intake.company_name, intake.client_needs_summary, intake.project_scope, intake.goals_and_objectives, intake.recommended_services]);

  const result = new Map<string, Flag>();
  for (const [section, text] of Object.entries(sections) as [Part, string][]) {
    for (const { kind, key, text: words } of findCommitments(text)) {
      const name = `${kind}:${key}`;
      if (agreed.has(name)) continue;
      const id = `${section}-${kind}-${hashText(name).slice(0, 12)}`;
      if (!result.has(id)) result.set(id, { id, kind, section, text: words, blocking: !mentioned.has(name), status: "open" });
    }
  }
  return [...result.values()];
}

import { labels, type Intake } from "@/lib/intake/validate";
import { hashText, type Part, type Sections } from "./sections";
import { readSentence, splitSentences, states } from "./support";

/**
 * Finds promises in proposal text and compares them with the recorded call details.
 *
 * This detects patterns. It does not prove that a sentence is true, and it can miss a promise
 * worded in an unusual way, so a person must still read the text.
 */
export type CommitmentKind = "money" | "percentage" | "discount" | "date" | "duration" | "delivery" | "guarantee" | "terms";
export type Flag = {
  id: string; kind: CommitmentKind; section: Part; text: string;
  /** The sentence it was found in. Missing on flags saved before this was recorded. */
  sentence?: string;
  /** False only when another call detail states the same claim. Worth a look, but not invented. */
  blocking: boolean;
  /** Which call detail supports it, and the words. Kept with the version as the record of why. */
  support?: { field: string; quote: string };
  status: "open" | "dismissed";
  /** Written by the database when a person closes the flag. */
  reason?: string; dismissed_at?: string; dismissed_by?: string; dismissed_name?: string;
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
  // An amount with no currency, close to a word about price.
  { kind: "money", pattern: new RegExp(`(?<=\\b(?:prices?|priced|costs?|fees?|total|budget|pay|charges?)\\b[^.\\n]{0,30}?)(?<![\\p{L}\\d.,])(?:(?:\\d{5,}|\\d{1,3}(?:,\\d{3})+)(?:\\.\\d+)?${scale}|${number}\\s*(?:thousand|million|billion|bn|k|m)\\b)`, flags), key: (text) => moneyKey(text).replace("?", "amount") },
  // A currency on its own, such as "payable in US dollars".
  { kind: "money", pattern: /\b(?:naira|US dollars?|dollars|pounds sterling|British pounds|euros)\b/giu, key: (text) => `currency:${currencyNames.find(([name]) => name.test(text))![1]}` },
  { kind: "percentage", pattern: new RegExp(`(?<![\\p{L}\\d.,])${number}\\s*(?:%|per ?cent\\b|percent\\b)`, flags), key: (text) => String(toNumber(new RegExp(`^${number}`, "i").exec(text)![0])) },
  { kind: "discount", pattern: /\b(?:discount\w*|rebates?|refund\w*|money[- ]back|waiv(?:e|ed|er|ing)|complimentary|free of charge|(?:at|for) no (?:extra|additional|further)? ?(?:cost|charge)|free (?:trial|support|training|maintenance|hosting|upgrades?|updates?|months?|weeks?|work|consultation)|half[- ]price|special (?:offer|rate|price))\b/giu, key: lower },
  { kind: "guarantee", pattern: /\b(?:guarant\w*|warrant(?:y|ies|s|ed)|promis(?:e|es|ed|ing)|risk[- ]free|no[- ]risk|zero[- ]downtime|service[- ]level|SLAs?|24\/7|round the clock|indemni\w*|liabilit\w*|penalt(?:y|ies))\b/giu, key: lower },
  { kind: "terms", pattern: /\b(?:unlimited|lifetime|perpetual|exclusiv(?:e|ity)|deposits?|up[- ]?front|instal?lments?|payment terms|pay(?:able|ment)? (?:on|upon|within)|net \d+|cancel (?:at )?any ?time|no obligation|fixed[- ](?:price|fee|cost)|no hidden (?:fees|costs?|charges)|(?:best|lowest) price|price match\w*|compensat\w*|at (?:our|no) (?:own )?expense)\b/giu, key: lower },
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

/** Where each promise is in the text, in the order the detectors found them. */
function locate(text: string): (Found & { start: number; end: number })[] {
  const found: (Found & { start: number; end: number })[] = [];
  for (const { kind, pattern, key } of detectors) {
    for (const match of text.matchAll(pattern)) {
      const range = { start: match.index, end: match.index + match[0].length };
      // A date inside a longer date that was already found is the same promise.
      if (found.some((item) => item.kind === kind && item.start <= range.start && item.end >= range.end)) continue;
      found.push({ kind, key: key(match[0]), text: match[0].trim(), ...range });
    }
  }
  return found;
}

export const findCommitments = (text: string): Found[] => locate(plain(text)).map(({ kind, key, text: words }) => ({ kind, key, text: words }));

const keysIn = (texts: string[]) => new Set(texts.flatMap(findCommitments).map(({ kind, key }) => `${kind}:${key}`));

function analyse(text: string) {
  return splitSentences(plain(text)).map((sentence) => {
    const found = locate(sentence);
    return { found, sentence: readSentence(sentence, found.map(({ start, end, kind, key }) => ({ start, end, name: `${kind}:${key}` }))) };
  });
}

// The price and the timeline need their own confirmation, so call notes can never support them.
const priceTalk = /\b(?:price[ds]?|pricing|fees?|quot(?:e|es|ed|ation)|invoic\w*|charg(?:e|es|ed|ing)|pay(?:s|ing|ment|ments|able)?|paid|deposits?|instal?lments?|budget|rates?|total|(?:the|our|total|project) costs?|(?:it|this|project|portal|work|service) (?:will )?costs?|will cost)\b/i;
const deliveryTalk = /\b(?:deliver\w*|complet\w*|launch\w*|go(?:es)? live|live|ready|finish\w*|timeline|schedule|deadline|hand ?over|roll ?out|build\w*|develop\w*|implement\w*|project|we(?: will|'ll)? (?:start|begin))\b/i;
function needsConfirmation(section: Part, kind: CommitmentKind, sentence: string, inSentence: Found[]): boolean {
  // A discount changes the price, so nothing in the same sentence can be supported by notes either.
  if (section === "timeline" || section === "pricing" || inSentence.some((item) => item.kind === "discount")) return true;
  if (priceTalk.test(sentence)) return true;
  return (kind === "date" || kind === "duration" || kind === "delivery") && deliveryTalk.test(sentence);
}

/** The call details that can support a claim. The price, timeline and internal pricing note cannot. */
const supportFields = ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"] as const;

/**
 * One flag for each different promise, in each sentence of each section, that the recorded price
 * and timeline do not support. It blocks unless another call detail states the same claim.
 */
export function checkCommitments(sections: Partial<Sections>, intake: Intake): Flag[] {
  const { currency, min_minor, max_minor } = intake.estimated_pricing;
  // The timeline supports only when work happens. A discount typed into it is still a discount.
  const agreed = new Set([...keysIn([intake.proposed_timeline])].filter((name) => /^(?:date|duration|delivery):/.test(name)));
  if (currency) {
    agreed.add(`money:currency:${currency}`);
    for (const amount of [min_minor, max_minor]) if (amount !== null) agreed.add(`money:${currency}:${amount}`).add(`money:amount:${amount}`);
  }
  const details = supportFields.flatMap((field) => analyse(intake[field]).map(({ sentence }) => ({ field: labels[field], sentence })));

  const result = new Map<string, Flag>();
  /** How many different sentences already made this promise in this section. */
  const seen = new Map<string, string[]>();
  for (const [section, text] of Object.entries(sections) as [Part, string][]) {
    for (const { found, sentence } of analyse(text)) {
      for (const { kind, key, text: words } of found) {
        const name = `${kind}:${key}`;
        if (agreed.has(name)) continue;
        // Each sentence has its own flag, so a reason given for one never covers another.
        const base = `${section}-${kind}-${hashText(name).slice(0, 12)}`;
        const sentences = seen.get(base) ?? [];
        seen.set(base, sentences);
        if (sentences.includes(sentence.text)) continue;
        sentences.push(sentence.text);
        const id = sentences.length === 1 ? base : `${base}-${sentences.length}`;
        const match = needsConfirmation(section, kind, sentence.text, found) ? undefined : details.find((detail) => states(detail.sentence, sentence));
        result.set(id, {
          id, kind, section, text: words, sentence: sentence.text, blocking: !match, status: "open",
          ...(match && { support: { field: match.field, quote: match.sentence.text } }),
        });
      }
    }
  }
  return [...result.values()];
}

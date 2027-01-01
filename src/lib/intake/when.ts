// Lengths of time and dates written in ordinary words. Nothing is guessed: a date without a year
// is reported as having none. Safe to use in the browser.
import { anyMonth, number, toNumber } from "./numbers";

const unitDays: Record<string, number> = {
  minute: 1 / 1440, hour: 1 / 24, hr: 1 / 24, day: 1, week: 7, wk: 7, fortnight: 14, sprint: 14, month: 30, mth: 30, quarter: 91, year: 365, yr: 365,
};
const unit = `(?:${Object.keys(unitDays).join("|")})s?`;
const pace = "(?:(?:business|working|calendar|full)[\\s-]+)?";
const begin = "(?<![\\p{L}\\p{N}.,])";
const ranges = new RegExp(`${begin}(?<low>${number})(?:\\s*(?<first>${unit}))?\\s*(?<join>-|–|—|to|or)\\s*(?<high>${number})[\\s-]*${pace}(?<unit>${unit})\\b`, "giu");
const singles = new RegExp(`${begin}(?<low>${number}|an?(?=\\s))[\\s-]*${pace}(?<unit>${unit})\\b`, "giu");

/** A length of time. The days are approximate for months and years. */
export type Span = { text: string; start: number; end: number; low: number; high: number; reversed: boolean };

const daysOf = (name: string) => unitDays[name.toLowerCase().replace(/s$/, "")]!;
const amount = (text: string) => (/^an?$/i.test(text) ? 1 : toNumber(text));

export function readDurations(text: string): Span[] {
  const found: Span[] = [];
  for (const pattern of [ranges, singles]) {
    for (const match of text.matchAll(pattern)) {
      const range = { start: match.index, end: match.index + match[0].length };
      if (found.some((item) => item.start < range.end && range.start < item.end)) continue;
      const part = match.groups!;
      const days = daysOf(part.unit!);
      const low = amount(part.low!) * (part.first ? daysOf(part.first) : days);
      const high = part.high ? amount(part.high) * days : low;
      found.push({ text: match[0].trim(), ...range, low: Math.min(low, high), high: Math.max(low, high), reversed: low > high && part.join?.toLowerCase() !== "or" });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** A date as written. The year is null when it was not given. */
export type When = { text: string; start: number; end: number; year: number | null; month: number; day: number | null; real: boolean; ambiguous: boolean };

const monthNumber = (name: string) => "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(name.slice(0, 3).toLowerCase()) / 3 + 1;
const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text));
const isReal = (year: number | null, month: number, day: number | null) =>
  month >= 1 && month <= 12 && (day === null || (day >= 1 && day <= new Date(Date.UTC(year ?? 2024, month, 0)).getUTCDate()));

const datePatterns: { pattern: RegExp; read: (part: Record<string, string | undefined>) => Pick<When, "year" | "month" | "day"> & { ambiguous?: boolean } }[] = [
  { pattern: /(?<![\d-])(?<y>\d{4})-(?<m>\d{1,2})-(?<d>\d{1,2})(?![\d-])/gu, read: ({ y, m, d }) => ({ year: Number(y), month: Number(m), day: Number(d) }) },
  {
    pattern: /(?<![\d/.-])(?<a>\d{1,2})(?<mark>[/.-])(?<b>\d{1,2})\k<mark>(?<y>\d{4}|\d{2})(?![\d/-])/gu,
    read: ({ a, b, y }) => {
      const [first, second] = [Number(a), Number(b)];
      // Day first, as written in Nigeria and the United Kingdom, unless only the other order is possible.
      const monthFirst = second > 12 && first <= 12;
      return { year: fullYear(y!), month: monthFirst ? first : second, day: monthFirst ? second : first, ambiguous: first <= 12 && second <= 12 && first !== second };
    },
  },
  { pattern: new RegExp(`(?<![\\p{L}\\d])(?<d>\\d{1,2})(?:st|nd|rd|th)?(?: of)?[ -](?<name>${anyMonth})\\b\\.?(?:,?[ -](?<y>\\d{4})\\b)?`, "giu"), read: ({ d, name, y }) => ({ year: y ? Number(y) : null, month: monthNumber(name!), day: Number(d) }) },
  { pattern: new RegExp(`(?<!\\p{L})(?<name>${anyMonth})\\.? (?<d>\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,? (?<y>\\d{4})\\b)?`, "giu"), read: ({ d, name, y }) => ({ year: y ? Number(y) : null, month: monthNumber(name!), day: Number(d) }) },
  { pattern: new RegExp(`(?<!\\p{L})(?<name>${anyMonth})\\.?,? (?<y>\\d{4})\\b`, "giu"), read: ({ name, y }) => ({ year: Number(y), month: monthNumber(name!), day: null }) },
];

export function readDates(text: string): When[] {
  const found: When[] = [];
  for (const { pattern, read } of datePatterns) {
    for (const match of text.matchAll(pattern)) {
      const range = { start: match.index, end: match.index + match[0].length };
      // "may" is also an ordinary word.
      if (match.groups!.name === "may" || found.some((item) => item.start < range.end && range.start < item.end)) continue;
      const { ambiguous = false, ...value } = read(match.groups!);
      found.push({ text: match[0].trim(), ...range, ...value, real: isReal(value.year, value.month, value.day), ambiguous });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

const two = (value: number) => String(value).padStart(2, "0");
/** YYYY-MM-DD for the last day a date can mean, or null when it is not complete. */
export function lastDay({ year, month, day, real }: When): string | null {
  if (!real || year === null) return null;
  return `${String(year).padStart(4, "0")}-${two(month)}-${two(day ?? new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
}
export const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

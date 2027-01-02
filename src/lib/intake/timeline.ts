// The proposed timeline is free text. What cannot be true is refused. What is possible but unusual
// is accepted, and needs a written explanation before submission. Safe to use in the browser.
import { daysBetween, lastDay, readDates, readDurations, type When } from "./when";
import { isMashed, looksLikeJunk, plain, wordsOf } from "./words";

/** Change these to make the warnings stricter or looser. They never refuse anything. */
export const timelineLimits = {
  /** A whole project shorter than this is worth a second look. */
  shortDays: 3,
  /** A project longer than this is worth a second look. */
  longDays: 3 * 365,
  /** Without years, a finish that comes before the start is refused if the following year would make the project longer than this. */
  wrapDays: 183,
};

type Mark = When & { role: "start" | "finish" | null };
const startWord = /\b(?:start\w*|begin\w*|commenc\w*|kick[- ]?off|from)\b/giu;
const finishWord = /\b(?:finish\w*|end(?:s|ing)?|complet\w*|deliver\w*|launch\w*|go(?:ing|es)?[- ]live|live|due|by|until|till|deadline|hand ?over|ready)\b/giu;

/** Each date with the nearest word before it that says whether it is a start or a finish. */
function marked(text: string): Mark[] {
  let from = 0;
  return readDates(text).map((date) => {
    const before = text.slice(from, date.start);
    const last = (pattern: RegExp) => [...before.matchAll(pattern)].at(-1)?.index ?? -1;
    const [start, finish] = [last(startWord), last(finishWord)];
    from = date.end;
    return { ...date, role: start < 0 && finish < 0 ? null : start > finish ? "start" : "finish" };
  });
}

const yearDay = ({ month, day }: When) => daysBetween("2024-01-01", `2024-${String(month).padStart(2, "0")}-${String(day ?? 1).padStart(2, "0")}`);
/** Whether the finish is before the start: for certain, perhaps (years are missing), or not. */
function order(start: When, finish: When): "reversed" | "unclear" | "right" {
  if (start.year !== null && finish.year !== null) {
    const [a, b] = [start, finish].map((date) => (date.ambiguous ? null : lastDay(date)));
    return a && b && b < a ? "reversed" : "right";
  }
  if (start.year !== null || finish.year !== null || !start.real || !finish.real) return "right";
  const gap = yearDay(finish) - yearDay(start);
  return gap >= 0 ? "right" : gap + 366 > timelineLimits.wrapDays ? "reversed" : "unclear";
}
function pairs(text: string): { start: Mark; finish: Mark }[] {
  const dates = marked(text);
  const joined = dates.slice(1).flatMap((finish, index) => {
    const start = dates[index]!;
    return /^\s*(?:-|–|—|to|until|till)\s*$/iu.test(text.slice(start.end, finish.start)) ? [{ start, finish }] : [];
  });
  const [start, finish] = [dates.find(({ role }) => role === "start"), dates.findLast(({ role }) => role === "finish")];
  return start && finish && joined.length === 0 ? [{ start, finish }] : joined;
}

/** The first and last day, when the text gives both as complete dates in the right order. */
export function timelineSpan(text: string): { start: string; finish: string } | null {
  const pair = pairs(text)[0];
  const [start, finish] = pair && !pair.start.ambiguous && !pair.finish.ambiguous ? [lastDay(pair.start), lastDay(pair.finish)] : [null, null];
  return start && finish && start <= finish ? { start, finish } : null;
}
/** The day the work starts, when the text says so with a complete date. */
export function startDay(text: string): string | null {
  const start = marked(text).find(({ role, ambiguous }) => role === "start" && !ambiguous);
  return start ? lastDay(start) : null;
}

const example = "such as “8 weeks” or “Finish by 30 June 2027”";

/** Why this timeline cannot be saved, or null. Blank is allowed in a draft. */
export function timelineProblem(value: string): string | null {
  const text = value.normalize("NFKC").trim();
  if (!text) return null;
  const words = wordsOf(text);
  if (words.length === 0) return `Describe the timeline in words, ${example}.`;
  // A number that a minus sign touches. A dash between two values is a range, and is not this.
  if (/(?:^|[^\p{L}\p{N}\s-]\s*|\p{L}\s+|\n)[-−–]\d/u.test(text) && readDurations(text.replace(/(^|[\s(:,])[-−–](?=\d)/gu, "$1")).length > 0) {
    return "A timeline cannot be negative. Enter how long the work will take.";
  }
  if (/\b(?:minus|negative)\s+\w+/iu.test(text) && readDurations(text).length > 0) return "A timeline cannot be negative. Enter how long the work will take.";
  const spans = readDurations(text);
  if (spans.some(({ high }) => high === 0)) return "A timeline cannot be zero. Enter how long the work will take.";
  const backwards = spans.find(({ reversed }) => reversed);
  if (backwards) return `“${backwards.text}” goes from the longer time to the shorter one. Put the shorter time first.`;
  const dates = readDates(text);
  const unreal = dates.find(({ real }) => !real);
  if (unreal) return `“${unreal.text}” is not a real date. Check the day and the month.`;
  const wrong = pairs(text).find(({ start, finish }) => order(start, finish) === "reversed");
  if (wrong) return `The finish (${wrong.finish.text}) is before the start (${wrong.start.text}). Correct the dates, or add the years if the finish is in a later year.`;
  if (spans.length === 0 && dates.length === 0) {
    if (!/\p{L}/u.test(text)) return `Say what “${text}” means, ${example}.`;
    if (words.every((word) => isMashed(word) || /^[a-z]$/i.test(plain(word))) || looksLikeJunk(text)) return `This is not a timeline that can be understood. Enter one, ${example}.`;
  }
  return null;
}

export type TimelineWarning = { rule: string; message: string };
const vague = /\b(?:asap|as soon as possible|soon(?:est)?|urgent(?:ly)?|immediate(?:ly)?|quick(?:ly)?|right away|straight ?away|flexible|open[- ]ended|tb[acd]|to be (?:agreed|confirmed|decided|discussed)|whenever|ongoing)\b/iu;

/** What a person must explain before this timeline can be submitted. */
export function timelineWarnings(value: string, today: string): TimelineWarning[] {
  const text = value.normalize("NFKC").trim();
  if (!text || timelineProblem(text)) return [];
  const spans = readDurations(text);
  const dates = marked(text);
  const warnings: TimelineWarning[] = [];
  const add = (rule: string, message: string) => warnings.push({ rule, message });

  const longest = Math.max(0, ...spans.map(({ high }) => high));
  if (spans.length > 0 && longest < timelineLimits.shortDays) add("very_short", `“${text}” is a very short time for a project. Explain why it is enough.`);
  if (longest > timelineLimits.longDays) add("very_long", `“${text}” is longer than ${timelineLimits.longDays / 365} years. Explain why it is right.`);

  // A date that two countries would read differently is not judged, only questioned.
  const unsure = dates.find(({ ambiguous }) => ambiguous);
  if (unsure) add("date_order", `“${unsure.text}” could be read with the day or the month first. Write the month as a word, or explain which is meant.`);
  const noYear = dates.find(({ year }) => year === null);
  if (noYear) add("no_year", `“${noYear.text}” has no year. Add the year, or explain which one is meant.`);
  const last = dates.filter(({ role, ambiguous }) => role !== "start" && !ambiguous).flatMap((date) => lastDay(date) ?? []).sort().at(-1);
  if (last && last < today) add("past", `The delivery date in “${text}” has already passed. Correct it, or explain why it is right.`);
  if (last && daysBetween(today, last) > timelineLimits.longDays) add("far_date", `The delivery date in “${text}” is more than ${timelineLimits.longDays / 365} years away. Explain why it is right.`);

  if (spans.length === 0 && dates.length === 0 && !/\bQ[1-4]\b.{0,4}\d{4}|\b(?:first|second|third|fourth) quarter of \d{4}/iu.test(text)) {
    add("not_measurable", vague.test(text)
      ? `“${text}” does not say how long the work will take. Enter a length of time or a date, or explain why none can be given.`
      : `No length of time or date was found in “${text}”. Enter one, or explain what was agreed.`);
  }
  return warnings;
}

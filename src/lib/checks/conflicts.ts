// Compares the call details with the text of supporting files. Plain rules, no AI.
//
// A number alone proves nothing, so a value counts only beside a word that says what it is, such
// as "Budget" or "Timeline". These rules miss disagreements that are worded in other ways. Claude
// may notice some of those, and a person must still read the files.
import { splitSentences } from "@/lib/generation/support";
import { readAmounts } from "@/lib/intake/amounts";
import { formatMoney } from "@/lib/intake/money";
import type { Intake } from "@/lib/intake/validate";
import { lastDay, readDates, readDurations, type When } from "@/lib/intake/when";
import { isTerm, plain, wordsOf } from "@/lib/intake/words";

export type CheckFile = { id: string; filename: string; text: string; hash: string };
export type ConflictField = "price" | "proposed_timeline" | "date_of_call" | "client_needs_summary" | "project_scope" | "goals_and_objectives" | "recommended_services" | "other";
export type FileConflict = { field: ConflictField; file: CheckFile; formValue: string; fileValue: string; excerpt: string; message: string };

const EXCERPT = 220;
/** How far a value may be from the word that says what it is. */
const NEAR = 45;
/** Lengths of time this close are the same one in other units, such as 12 weeks and 3 months. */
const TOLERANCE = 0.1;
const PER_FILE = 12;

const tidy = (text: string) => text.normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").replace(/[^\S\n]+/g, " ");
/** Only the words around the disagreement are kept, never the rest of a private file. */
function around(sentence: string, at = 0): string {
  if (sentence.length <= EXCERPT) return sentence;
  const from = Math.max(0, Math.min(at - 60, sentence.length - EXCERPT));
  return `${from > 0 ? "…" : ""}${sentence.slice(from, from + EXCERPT).trim()}${from + EXCERPT < sentence.length ? "…" : ""}`;
}

type Placed = { start: number; end: number };
type Near<T> = { item: T; label: string; between: string; before: string; after: string };
/** Each value that is beside one of the labels, with the words between and around them. */
function beside<T extends Placed>(sentence: string, label: RegExp, items: T[], back = 20): Near<T>[] {
  const labels = [...sentence.matchAll(label)].map((match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }));
  return items.flatMap((item) => {
    const after = labels.filter(({ end }) => end <= item.start && item.start - end <= NEAR).at(-1);
    const ahead = labels.find(({ start }) => start >= item.end && start - item.end <= back);
    const found = after ?? ahead;
    if (!found) return [];
    const [from, to] = after ? [found.end, item.start] : [item.end, found.start];
    return [{ item, label: found.text, between: sentence.slice(from, to), before: sentence.slice(Math.max(0, Math.min(found.start, item.start) - 25), Math.min(found.start, item.start)), after: sentence.slice(Math.max(found.end, item.end), Math.max(found.end, item.end) + 18) }];
  });
}

// ---------------------------------------------------------------- price

const priceLabel = /\b(?:budget(?:ed)?|prices?|pricing|costs?|amount|fees?|quot(?:e|ed|ation)|investment|contract value)\b/giu;
const otherCost = /\b(?:per|each|every|monthly|weekly|daily|hourly|yearly|annual(?:ly)?|an? (?:month|week|day|year|order|hour)|deposit|instal?lments?|discount|previous(?:ly)?|competitors?|salar(?:y|ies)|revenue|turnover)\b/iu;
const costOfSomethingElse = /\b(?:delivery|shipping|transport|fuel|current|monthly|weekly|annual|staff|labou?r|average|running|unit|operating|hosting|licen[cs]e)\s+$/iu;
const upTo = /\b(?:up to|max(?:imum)?|no more than|not exceed\w*|under|below|within|at most|less than)\b/iu;
const atLeast = /\b(?:at least|min(?:imum)?|from|over|above|more than)\b/iu;

function priceConflicts(intake: Intake, file: CheckFile, sentences: string[]): FileConflict[] {
  const { currency, min_minor: low, max_minor: high } = intake.estimated_pricing;
  if (!currency || low === null || high === null) return [];
  const formValue = low === high ? formatMoney(low, currency) : `${formatMoney(low, currency)} to ${formatMoney(high, currency)}`;
  return sentences.flatMap((sentence) => {
    const amounts = readAmounts(sentence);
    const near = beside(sentence, priceLabel, amounts, 12)
      .find(({ between, before, after }) => !otherCost.test(between) && !otherCost.test(after) && !costOfSomethingElse.test(before));
    if (!near) return [];
    const first = near.item;
    const next = amounts[amounts.indexOf(first) + 1];
    const range = next && /^\s*(?:-|–|—|to|and)\s*$/iu.test(sentence.slice(first.end, next.start)) ? next : null;
    const open = range ? "" : `${near.between} ${near.after}`;
    const from = upTo.test(open) ? 0 : first.minor;
    const to = range ? range.minor : atLeast.test(open) && !upTo.test(open) ? Infinity : first.minor;
    const stated = first.currency ?? range?.currency ?? null;
    const otherCurrency = stated !== null && stated !== currency;
    if (!otherCurrency && from <= high && to >= low) return [];
    const fileValue = range ? `${first.text} to ${range.text}` : first.text;
    return [{
      field: "price" as const, file, formValue, fileValue, excerpt: around(sentence, first.start),
      message: otherCurrency ? `The form has a price in ${currency}, but the file has one in ${stated}.` : "The price in the form is not the one in the file.",
    }];
  });
}

// ---------------------------------------------------------------- timeline and dates

const timeLabel = /\b(?:time ?lines?|time ?frames?|duration|deadline|turnaround|complet(?:e|ed|ion)|deliver(?:y|ed)?|launch(?:ed)?|go(?:ing|es)?[- ]live|finish(?:ed)?|ready|due|project (?:length|period)|implementation)\b/giu;
// A delivery of goods, or time spent on something other than the project.
const otherTime = /\b(?:orders?|parcels?|shipments?|couriers?|drivers?|goods|stock|support|warranty|maintenance|payments?|invoices?|respon(?:se|d)\w*|refunds?|per|every|each|ago|last|currently|experience)\b/iu;

/** A year that is missing is never assumed. Then only the day and month can be compared. */
function sameDate(a: When, b: When): boolean {
  const day = a.day === null || b.day === null || a.day === b.day;
  const same = a.month === b.month && day && (a.year === null || b.year === null || a.year === b.year);
  const swapped = (x: When, y: When) => x.ambiguous && x.day === y.month && x.month === y.day && (x.year === y.year || y.year === null);
  return same || swapped(a, b) || swapped(b, a);
}

function timelineConflicts(intake: Intake, file: CheckFile, sentences: string[]): FileConflict[] {
  const form = tidy(intake.proposed_timeline);
  const spans = readDurations(form);
  const dates = readDates(form).filter(({ real }) => real);
  const total = spans.reduce((sum, { high }) => sum + high, 0);
  const wholes = spans.length > 1 ? [...spans, { low: total, high: total }] : spans;
  return sentences.flatMap((sentence) => {
    const differs = (excerptAt: number, fileValue: string, message: string): FileConflict[] =>
      [{ field: "proposed_timeline", file, formValue: intake.proposed_timeline, fileValue, excerpt: around(sentence, excerptAt), message }];
    const about = <T extends Placed>(items: T[]) => beside(sentence, timeLabel, items, 30)
      .filter(({ between, before, after }) => !otherTime.test(between) && !otherTime.test(before) && !otherTime.test(after))[0]?.item;
    const length = spans.length > 0 ? about(readDurations(sentence)) : undefined;
    if (length && !wholes.some(({ low, high }) => length.low <= high * (1 + TOLERANCE) && length.high >= low * (1 - TOLERANCE))) {
      return differs(length.start, length.text, "The timeline in the form is not the one in the file.");
    }
    const date = dates.length > 0 ? about(readDates(sentence).filter(({ real }) => real)) : undefined;
    return date && !dates.some((other) => sameDate(date, other)) ? differs(date.start, date.text, "The date in the form's timeline is not the one in the file.") : [];
  });
}

const callLabel = /\b(?:discovery|call(?:ed)?|meeting|met|spoke)\b/giu;
const laterMeeting = /\b(?:next|follow[- ]?up|upcoming|future|another|second|will|deliver\w*|deadline|launch|due|by|before|until)\b/iu;

function callConflicts(intake: Intake, file: CheckFile, sentences: string[]): FileConflict[] {
  const call = readDates(intake.date_of_call)[0];
  if (!call || !lastDay(call)) return [];
  return sentences.flatMap((sentence) => {
    const found = beside(sentence, callLabel, readDates(sentence).filter(({ real }) => real), 25)
      .find(({ between, before }) => !laterMeeting.test(between) && !laterMeeting.test(before));
    if (!found || sameDate(found.item, call)) return [];
    return [{
      field: "date_of_call" as const, file, formValue: intake.date_of_call, fileValue: found.item.text, excerpt: around(sentence, found.item.start),
      message: "The file gives a different date for a call or meeting. It may be a different meeting, so say which is right.",
    }];
  });
}

// ---------------------------------------------------------------- scope and requirements

/** Kinds of work that are recognised by name. Anything else needs an explicit exclusion, or Claude. */
const works: [string, RegExp][] = [
  ["a website", /\b(?:web ?sites?|landing pages?|web pages?)\b/iu],
  ["a mobile application", /\b(?:mobile (?:app(?:lication)?s?|version)|(?:android|ios|iphone|phone) app(?:lication)?s?)\b/iu],
  ["a portal or web application", /\b(?:portals?|web app(?:lication)?s?)\b/iu],
  ["a dashboard", /\bdashboards?\b/iu],
  ["online payments", /\b(?:online payments?|payment (?:gateway|integration|processing)|card payments?)\b/iu],
  ["an online shop", /\b(?:e-?commerce|online (?:shop|store))\b/iu],
  ["a chatbot", /\bchat ?bots?\b/iu],
  ["a CRM", /\bCRM\b/iu],
  ["an inventory system", /\b(?:inventory|stock) (?:system|management|tracking|control)\b/iu],
  ["appointment booking", /\b(?:appointment|online) bookings?\b|\bbooking (?:system|website|portal)\b/iu],
  ["staff training", /\b(?:staff|user|team) training\b/iu],
  ["data migration", /\bdata migration\b/iu],
  ["hosting", /\b(?:web ?)?hosting\b/iu],
  ["search engine work", /\bSEO\b|\bsearch engine optimi[sz]ation\b/iu],
];
const worksIn = (text: string) => works.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);

const requirement = /\b(?:needs?|requir\w*|must|wants?|includ\w*|builds?|provides?|scope|features?|should|would like|expects?|deliverables?|services?)\b/iu;
const scopeLabel = /^\W*(?:(?:project|agreed|full) )?(?:scope|deliverables?|services?|requirements?|features?|work)(?: (?:of work|required|needed|includes?|covers?|is|are))?\s*(?::|-|–|covers?\b|includes?\b|is\b)/iu;
const exclusionAfter = /^(?<subject>.{3,90}?)\s+(?:(?:is|are|was|were|will be|has been|have been)\s+)?(?:not (?:included|required|needed|necessary|wanted|in scope|part of)|(?:will|would|should|must) not be (?:included|required|needed|built|provided)|excluded|out of scope|no longer (?:required|needed|wanted))/iu;
const exclusionBefore = /\b(?:excluding|excludes?|(?:do|does|did|will) not (?:include|require|need|want|cover)|don'?t (?:include|require|need|want)|doesn'?t (?:include|require|need|want|cover))\s+(?<subject>.{3,90})/iu;
const exclusionList = /^\W*(?:not included|not required|not needed|out of scope|exclusions?|excluded)\s*(?::|-|–)\s*(?<subject>.{3,200})/iu;
const noise = new Set("scope included include required require excluded feature features system service services part new phase stage currently".split(" "));

const stem = (word: string) => {
  const letters = plain(word);
  const single = letters.length > 3 ? letters.replace(/(?<!s)s$/, "") : letters;
  return single.length > 5 ? single.replace(/ing$/, "") : single;
};
const termsOf = (text: string) => [...new Set(wordsOf(text).filter((word) => isTerm(word) && !noise.has(plain(word))).map(stem))];

type Exclusion = { sentence: string; terms: string[]; subject: string };
/** The things a sentence plainly says are not part of the work. */
function exclusions(sentence: string): Exclusion[] {
  const subject = (exclusionList.exec(sentence) ?? exclusionAfter.exec(sentence) ?? exclusionBefore.exec(sentence))?.groups?.subject;
  if (!subject) return [];
  return subject.split(/,|;|\/|\band\b|\bor\b|\bbut\b/iu).map((part) => ({ sentence, subject: part.trim().replace(/^(?:an?|the|any|that)\s+/iu, "").replace(/[.:]+$/, ""), terms: termsOf(part) }))
    .filter(({ terms }) => terms.length > 0 && terms.length <= 4 && terms.some((term) => term.length >= 4));
}

const formTexts = ["project_scope", "recommended_services", "client_needs_summary", "goals_and_objectives"] as const;

function requirementConflicts(intake: Intake, file: CheckFile, sentences: string[]): FileConflict[] {
  const form = formTexts.flatMap((field) => splitSentences(tidy(intake[field])).map((sentence) => ({ field, sentence, out: exclusions(sentence) })));
  const inFile = sentences.map((sentence) => ({ sentence, out: exclusions(sentence) }));
  const asksFor = (sentence: string, out: Exclusion[], terms: string[]) => {
    if (out.some((item) => terms.every((term) => item.terms.includes(term)) || item.terms.every((term) => terms.includes(term)))) return false;
    const words = new Set(wordsOf(sentence).map(stem));
    return terms.every((term) => words.has(term));
  };
  const found: FileConflict[] = [];
  const add = (field: ConflictField, formValue: string, fileValue: string, sentence: string, message: string) =>
    found.push({ field, file, formValue: around(formValue), fileValue, excerpt: around(sentence, Math.max(0, sentence.indexOf(fileValue))), message });

  for (const { sentence, out } of inFile) {
    for (const { terms, subject } of out) {
      const asked = form.find((item) => (item.field === "project_scope" || item.field === "recommended_services" || requirement.test(item.sentence)) && asksFor(item.sentence, item.out, terms));
      if (asked) add(asked.field, asked.sentence, subject, sentence, `The file says that “${subject}” is not part of the work, but the form asks for it.`);
    }
  }
  for (const { field, out, sentence: formSentence } of form) {
    for (const { terms, subject } of out) {
      const asked = inFile.find((item) => (requirement.test(item.sentence) || wordsOf(item.sentence).length <= 8) && asksFor(item.sentence, item.out, terms));
      if (asked) add(field, formSentence, subject, asked.sentence, `The form says that “${subject}” is not part of the work, but the file asks for it.`);
    }
  }

  // "Website only" against "Website and mobile application".
  const everything = formTexts.map((field) => tidy(intake[field])).join("\n");
  const inForm = worksIn(everything);
  if (inForm.length === 0) return found;
  const limited = form.find(({ field, sentence }) => field === "project_scope" && /\bonly\b/iu.test(sentence) && worksIn(sentence).length > 0);
  for (const { sentence, out } of inFile) {
    const listed = worksIn(sentence).filter((name) => !out.some(({ subject }) => worksIn(subject).includes(name)));
    if (listed.length === 0) continue;
    const labelled = scopeLabel.test(sentence);
    const more = labelled || (limited && (requirement.test(sentence) || wordsOf(sentence).length <= 8)) ? listed.filter((name) => !inForm.includes(name)) : [];
    if (more.length > 0) {
      add("project_scope", limited?.sentence ?? intake.project_scope, more.join(" and "), sentence, `The file includes ${more.join(" and ")}, which the form does not mention.`);
    } else if (/\bonly\b/iu.test(sentence) && (labelled || requirement.test(sentence))) {
      const asked = worksIn(tidy(`${intake.project_scope}\n${intake.recommended_services}`)).filter((name) => !listed.includes(name));
      if (asked.length > 0) add("project_scope", intake.project_scope, `${listed.join(" and ")} only`, sentence, `The file limits the work to ${listed.join(" and ")}, but the form also asks for ${asked.join(" and ")}.`);
    }
  }
  return found;
}

/** Every disagreement between the form and the files. Each file is compared on its own, so both sides of a disagreement between two files are shown. */
export function findFileConflicts(intake: Intake, files: CheckFile[]): FileConflict[] {
  return files.flatMap((file) => {
    const sentences = splitSentences(tidy(file.text));
    const found = [priceConflicts, timelineConflicts, callConflicts, requirementConflicts].flatMap((find) => find(intake, file, sentences));
    // The same value stated twice in one file is one disagreement.
    const seen = new Set<string>();
    return found.filter(({ field, fileValue }) => {
      const key = `${field}:${fileValue.toLowerCase()}`;
      return !seen.has(key) && seen.add(key);
    }).slice(0, PER_FILE);
  });
}

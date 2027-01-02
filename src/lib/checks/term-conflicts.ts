// More rules for the comparison in conflicts.ts: payment terms, quantities, and lines with the same label.
// Each one needs both sides to state the same kind of thing. A fact that only one side gives is never a disagreement.
import { number, toNumber } from "@/lib/intake/numbers";
import { plain, wordsOf } from "@/lib/intake/words";

export type Stated = { value: string; at: number };
export type Difference = { form: string; file: Stated; message: string };

// ---------------------------------------------------------------- payment terms

const early = "(?:up[- ]?front|deposit|advance|down ?payment|(?:on|at|before) (?:signing|signature|start|commencement|kick[- ]?off)|before (?:work|the work|we|you))";
const depositPatterns = [new RegExp(`(?<value>\\d{1,3}(?:\\.\\d+)?)\\s?(?:%|per ?cent)[^.;\\n]{0,25}?\\b${early}`, "iu"), new RegExp(`\\b${early}[^.;\\n\\d]{0,20}?(?<value>\\d{1,3}(?:\\.\\d+)?)\\s?(?:%|per ?cent)`, "iu")];
const termPatterns = [/\bnet[- ]?(?<value>\d{1,3})\b/iu, /\b(?:pay\w*|invoices?|settled?)\b[^.;\n]{0,40}?\b(?:within|in|after)\s+(?<value>\d{1,3})\s+(?:\w+ )?days\b/iu];
const partPatterns = [new RegExp(`\\b(?<value>${number})\\s+(?:equal |monthly |quarterly )?(?:instal?ments|payments|milestone payments)\\b`, "iu")];
const read = (patterns: RegExp[], text: string): (Stated & { amount: number }) | null => {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) return { value: match[0].trim(), at: match.index, amount: toNumber(match.groups!.value!) };
  }
  return null;
};
const paymentKinds = [["the payment due at the start", depositPatterns], ["the time allowed for payment", termPatterns], ["the number of payments", partPatterns]] as const;

// ---------------------------------------------------------------- quantities

// Things that a proposal is sized by. Complaints, orders and customers are counted for many other reasons.
const counted = "users?|staff|employees|branch(?:es)?|locations?|offices?|stores?|shops?|sites?|clinics?|hospitals?|schools?|warehouses?|pages?|screens?|forms?|reports?|modules?|languages?|products?|devices?|tablets?|licen[cs]es?|web ?sites?|apps?|dashboards?|workshops?|sessions?|videos?|designs?|vehicles?|rooms?|teams?|departments?|currencies|revisions?";
const quantity = new RegExp(`(?<![\\p{L}\\d.,%₦$£€])(?<limit>(?:up to|at least|more than|over|about|around|approximately|nearly|almost|under)\\s+)?(?<value>${number})\\s+(?:(?!(?:days?|weeks?|months?|years?|hours?|minutes?|per|of)\\b)\\p{L}+\\s+)?(?<thing>${counted})\\b`, "giu");
const singular = (word: string) => plain(word).replace(/ /g, "").replace(/currencies$/, "currency").replace(/branches$/, "branch").replace(/licence/, "license").replace(/(?<!s)s$/, "");

type Count = Stated & { thing: string; amount: number; limit: string };
const countsIn = (text: string): Count[] => [...text.matchAll(quantity)].map((match) => ({
  value: match[0].trim(), at: match.index, thing: singular(match.groups!.thing!), amount: toNumber(match.groups!.value!), limit: match.groups!.limit?.trim().toLowerCase() ?? "",
}));
export const agrees = (a: Pick<Count, "amount" | "limit">, b: Pick<Count, "amount" | "limit">): boolean => {
  const within = (loose: Pick<Count, "amount" | "limit">, exact: Pick<Count, "amount" | "limit">) => (/up to|under/.test(loose.limit) ? exact.amount <= loose.amount : /at least|more|over/.test(loose.limit) ? exact.amount >= loose.amount
    : /about|around|approx|nearly|almost/.test(loose.limit) ? Math.abs(exact.amount - loose.amount) <= loose.amount * 0.2 : exact.amount === loose.amount);
  return within(a, b) || within(b, a);
};

// ---------------------------------------------------------------- the same label on both sides

const labelled = /^\W*(?<label>\p{L}[\p{L} ]{2,28}?)\s*:\s*(?<value>\S.{0,120})$/u;
// Compared by their own rules, or expected to be worded differently.
const otherLabels = /^(?:budget|prices?|pricing|costs?|fees?|time ?lines?|time ?frames?|duration|deadline|scope.*|deliverables?|services?|requirements?|goals?|objectives?|notes?|summary|background|problems?|needs?|client|company|contact|name|email|phone|date|call|title|subject|from|to|example|website)$/iu;
const labelsIn = (sentences: string[]) => sentences.flatMap((sentence) => {
  const found = labelled.exec(sentence.trim())?.groups;
  return found && !otherLabels.test(found.label!.trim()) ? [{ label: plain(found.label!.trim()), value: found.value!.trim(), sentence }] : [];
});
const wordSet = (text: string) => new Set(wordsOf(text).map((word) => plain(word)));

/**
 * Compares each sentence of one file with the form's own words. The form and the file as a whole are read once, here, and not
 * again for every sentence: a long file has about a thousand of them.
 */
export function termComparer(formSentences: string[], fileSentences: string[]): (sentence: string) => Difference[] {
  const payments = paymentKinds.map(([name, patterns]) => ({ name, patterns: [...patterns], stated: formSentences.flatMap((text) => { const item = read([...patterns], text); return item ? [{ ...item, text }] : []; }) }));
  const inForm = formSentences.flatMap((text) => countsIn(text).map((item) => ({ ...item, text })));
  // If the file gives the form's number anywhere, its other numbers are about something else.
  const settled = new Set<string>();
  if (inForm.length > 0) {
    const key = ({ thing, amount, limit }: Count) => `${thing}|${amount}|${limit}`;
    const once = (counts: Count[]) => [...new Map(counts.map((item) => [key(item), item])).values()];
    const inFile = once(fileSentences.flatMap(countsIn));
    for (const item of once(inForm)) if (inFile.some((other) => other.thing === item.thing && agrees(item, other))) settled.add(item.thing);
  }
  const formLabels = labelsIn(formSentences).map((item) => ({ ...item, words: [...wordSet(item.value)] }));

  return (sentence) => {
    const found: Difference[] = [];
    for (const { name, patterns, stated } of payments) {
      const file = stated.length > 0 ? read(patterns, sentence) : null;
      if (file && !stated.some(({ amount }) => amount === file.amount)) found.push({ form: stated[0]!.text, file, message: `The form and the file give different payment terms for ${name}. Please review both.` });
    }
    for (const file of inForm.length > 0 ? countsIn(sentence) : []) {
      const same = settled.has(file.thing) ? undefined : inForm.find(({ thing }) => thing === file.thing);
      if (same) found.push({ form: same.text, file, message: `The form says “${same.value}”, but the file says “${file.value}”. Please review both values.` });
    }
    for (const { label, value } of formLabels.length > 0 ? labelsIn([sentence]) : []) {
      const same = formLabels.filter((item) => item.label === label);
      const words = wordSet(value);
      if (same.length === 0 || same.some((item) => item.words.some((word) => word.length > 2 && words.has(word)))) continue;
      found.push({ form: same[0]!.sentence, file: { value, at: 0 }, message: `The form and the file give different values for “${label}”. Please review both.` });
    }
    return found;
  };
}

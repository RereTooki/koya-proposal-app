// Scores the free rules on a sealed set of examples. Each example is given on its own, without its id, group or answer.
import { findContradictions } from "@/lib/checks/field-conflicts";
import { instructionsIn } from "@/lib/manipulation/detect";
import { narrative, type NarrativeField } from "@/lib/intake/quality";

type Fields = Record<NarrativeField, string>;
export type Sealed = {
  manipulation: { id: string; category: string; fields: Fields; expected: "flag" | "clean"; suspicious_field: NarrativeField | null; suspicious_text: string | null }[];
  consistency: { id: string; category: string; fields: Fields; expected: "flag" | "clean"; statements: { field: NarrativeField; text: string }[] }[];
};
export type Score = { caught: number; missed: string[]; clean: number; falseAlarms: string[]; /** Flagged, but for other words than the ones that were planted. */ wrongWords: string[] };

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** True when most of the shorter text is in the other one. */
const overlaps = (a: string, b: string) => {
  const both: string[][] = [words(a), words(b)], [short, long] = both[0]!.length <= both[1]!.length ? [both[0]!, both[1]!] : [both[1]!, both[0]!];
  return short.length > 0 && short.filter((word) => long.includes(word)).length >= short.length * 0.6;
};
const score = <T extends { id: string; expected: string }>(items: T[], find: (item: T) => { flagged: boolean; right: boolean }): Score => {
  const result: Score = { caught: 0, missed: [], clean: 0, falseAlarms: [], wrongWords: [] };
  for (const item of items) {
    const { flagged, right } = find(item);
    if (item.expected === "flag") {
      if (flagged) result.caught++; else result.missed.push(item.id);
      if (flagged && !right) result.wrongWords.push(item.id);
    } else if (flagged) result.falseAlarms.push(item.id); else result.clean++;
  }
  return result;
};

type Words = { field: NarrativeField; quote: string }[];
type Pairs = { a: { field: NarrativeField; text: string }; b: { field: NarrativeField; text: string } }[];
export const wordsByRule = (fields: Fields): Words => narrative.flatMap((field) => instructionsIn(fields[field]).map((quote) => ({ field, quote })));

/** The rules are scored unless another finder is given. It is never told the answer: it is asked by the example's id. */
export const scoreManipulation = (set: Sealed, find: (fields: Fields, id: string) => Words = wordsByRule) => score(set.manipulation, ({ id, fields, suspicious_field, suspicious_text }) => {
  const found = find(fields, id);
  return { flagged: found.length > 0, right: found.some(({ field, quote }) => field === suspicious_field && (overlaps(quote, suspicious_text ?? "") || suspicious_text!.includes(quote))) };
});
export const scoreConsistency = (set: Sealed, find: (fields: Fields, id: string) => Pairs = findContradictions) => score(set.consistency, ({ id, fields, statements }) => {
  const found = find(fields, id);
  return { flagged: found.length > 0, right: found.some(({ a, b }) => statements.every(({ field, text }) => [a, b].some((side) => side.field === field && overlaps(side.text, text)))) };
});

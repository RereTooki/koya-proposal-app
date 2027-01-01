// Number, month and day words, as patterns. Safe to use in the browser.
const units = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const small = `(?:(?:${tens.slice(2).join("|")})(?:[ -](?:${units.slice(1, 10).join("|")}))?|${[...units].reverse().join("|")}|an?(?= (?:hundred|thousand|million|billion)))`;
const words = `(?:${small}(?:[ -](?:hundred|thousand|million|billion))*)`;
export const digits = String.raw`\d[\d,]*(?:\.\d+)?`;
export const number = `(?:${digits}|${words})`;
export const scale = String.raw`(?:\s*(?:thousand|million|billion|bn|k|m)\b)?`;
export const scales: Record<string, number> = { hundred: 1e2, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9 };
export const months = "January|February|March|April|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec";
export const anyMonth = `(?:May|${months})`;
export const day = String.raw`\d{1,2}(?:st|nd|rd|th)?`;

export function toNumber(text: string): number {
  if (/^\d/.test(text)) return Number(text.replaceAll(",", ""));
  let total = 0;
  for (const word of text.toLowerCase().split(/[ -]/)) {
    if (word in scales) total = (total || 1) * scales[word]!;
    else total += word === "a" || word === "an" ? 1 : Math.max(units.indexOf(word), 0) + Math.max(tens.indexOf(word), 0) * 10;
  }
  return total;
}

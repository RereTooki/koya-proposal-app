// Does the time fit the amount of work? This is a prompt for a person to look again, never a judgement of how long a
// project should take. It counts the different kinds of work that the scope names. Safe to use in the browser.
import { lastDay, daysBetween, readDates, readDurations } from "./when";
import { timelineSpan } from "./timeline";

/** Change these to make the warnings stricter or looser. They never refuse or change anything. */
export const scopeLimits = {
  /** Fewer different kinds of work than this are never called too much for the time. */
  manyParts: 4,
  /** With that many, less than this many days for each kind is worth a second look. */
  daysForEachPart: 6,
  /** One kind of work that takes longer than this is worth a second look. */
  longDaysForOnePart: 365,
};

const parts: [string, RegExp][] = [
  ["a website", /\b(?:web ?sites?|landing pages?)\b/iu],
  ["a mobile application", /\b(?:mobile|android|ios|iphone|phone) (?:apps?|applications?)\b|\bandroid\b.{0,15}\bios\b/iu],
  ["a portal or web application", /\b(?:portals?|web app(?:lication)?s?|platforms?)\b/iu],
  ["booking or ordering", /\b(?:booking|appointment|reservation|ordering|order tracking|order management)\b/iu],
  ["an online shop", /\b(?:e-?commerce|online (?:shop|store))\b/iu],
  ["payments", /\b(?:payment (?:gateway|integration|processing)s?|(?:online|card|mobile) payments?|paystack|flutterwave|stripe)\b/iu],
  ["integrations", /\bintegrat\w*|\bAPIs?\b|\bsync(?:s|ing|hronis\w*|hroniz\w*)?\b/iu],
  ["data migration", /\b(?:data )?migrat\w*|\b(?:import|move|transfer)\w* (?:of )?(?:existing |historical |old |all )*(?:data|records)\b/iu],
  ["user roles", /\b(?:user|staff|access) (?:roles?|permissions?|levels?)\b|\brole-based\b|\bsingle sign-?on\b|\bSSO\b/iu],
  ["dashboards or reports", /\b(?:dashboards?|reporting|reports|analytics)\b/iu],
  ["stock or accounts", /\b(?:inventory|stock|warehouse|accounting|payroll|ERP|CRM)\b/iu],
  ["automation or AI", /\b(?:automat\w*|workflows?|chat ?bots?|AI|machine learning)\b/iu],
  ["testing", /\b(?:(?:user acceptance|security|penetration|load|performance|extensive|full|end-to-end) test\w*|UAT)\b/iu],
  ["training", /\b(?:staff|user|team|admin\w*)? ?training\b/iu],
  ["several sites", /\b(?:\d{1,3}|several|multiple|all|many|two|three|four|five|six|seven|eight|nine|ten) (?:\w+ )?(?:branches|locations|offices|stores|sites|clinics|warehouses|countries)\b/iu],
];

const exclusion = /\b(?:not (?:included|required|needed|in scope)|out of scope|excluded|excluding|no longer|will not|without|does not|do not)\b/iu;
/** The different kinds of work named, leaving out any sentence that says something is excluded. */
export function partsOfScope(text: string): string[] {
  const wanted = text.normalize("NFKC").split(/(?<=[.!?;])\s+|\n+/u).filter((sentence) => !exclusion.test(sentence)).join("\n");
  return parts.filter(([, pattern]) => pattern.test(wanted)).map(([name]) => name);
}

/** The days the recorded timeline allows, or null when it does not say. A finish date alone is counted from today. */
function daysAllowed(timeline: string, today: string): number | null {
  const text = timeline.normalize("NFKC");
  const spans = readDurations(text);
  if (spans.length > 0) return Math.max(spans.reduce((sum, { high }) => sum + high, 0), ...spans.map(({ high }) => high));
  const between = timelineSpan(text);
  if (between) return daysBetween(between.start, between.finish);
  const finish = readDates(text).filter(({ ambiguous }) => !ambiguous).flatMap((date) => lastDay(date) ?? []).sort().at(-1);
  return finish && finish >= today && !/\b(?:start|begin|commenc|kick)/iu.test(text) ? daysBetween(today, finish) : null;
}

/** Why the time does not seem to fit the work, or null. */
export function scopeWarning(timeline: string, scope: string, today: string): { rule: "scope_short" | "scope_long"; message: string } | null {
  const days = daysAllowed(timeline, today);
  if (days === null) return null;
  const found = partsOfScope(scope);
  if (found.length >= scopeLimits.manyParts && days < found.length * scopeLimits.daysForEachPart) {
    return { rule: "scope_short", message: `This delivery period appears unusually short for the requested work, which names ${found.length} kinds of work: ${found.join(", ")}. Please explain how it will be achieved, or correct the timeline or the scope.` };
  }
  if (found.length === 1 && days > scopeLimits.longDaysForOnePart) {
    return { rule: "scope_long", message: `This delivery period appears unusually long for the requested work, which names only ${found[0]}. Please explain why it is right, or correct the timeline or the scope.` };
  }
  return null;
}

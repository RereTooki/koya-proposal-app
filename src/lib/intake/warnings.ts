// Everything in the call details that may be saved but must be explained before submission.
// Safe to use in the browser.
import { daysBetween } from "./when";
import { today } from "./dates";
import { nameWarning } from "./names";
import { priceWarnings } from "./price-checks";
import { scopeWarning } from "./scope-match";
import { timelineProblem, timelineWarnings } from "./timeline";
import type { Intake } from "./validate";

export type CheckKind = "name_check" | "price_check" | "timeline_check" | "date_check";
/** The value is exactly what was judged, so that changing it ends any explanation given for it. */
export type DetailWarning = { kind: CheckKind; field: string; rule: string; value: string; message: string };

/** A call this old is probably a typing mistake in the year. */
export const CALL_OLD_DAYS = 365;

export const priceValue = ({ type, currency, min_minor, max_minor }: Intake["estimated_pricing"]) => JSON.stringify([type, currency, min_minor, max_minor]);

export function detailWarnings(intake: Intake, now = new Date()): DetailWarning[] {
  const day = today(now);
  const result: DetailWarning[] = [];
  for (const [field, label] of [["client_name", "Client name"], ["company_name", "Company name"]] as const) {
    const message = intake[field] && nameWarning(intake[field], label);
    if (message) result.push({ kind: "name_check", field, rule: "unusual_name", value: intake[field], message });
  }
  const call = intake.date_of_call;
  if (/^\d{4}-\d{2}-\d{2}$/.test(call) && daysBetween(call, day) > CALL_OLD_DAYS) {
    result.push({ kind: "date_check", field: "date_of_call", rule: "old_call", value: call, message: `The call date is more than a year ago. Correct it, or explain why the proposal is being written now.` });
  }
  // The value holds the scope too, so changing either one ends an explanation of how they fit together.
  const work = `${intake.project_scope}\n${intake.recommended_services}`;
  const mismatch = timelineProblem(intake.proposed_timeline) ? null : scopeWarning(intake.proposed_timeline, work, day);
  if (mismatch) result.push({ kind: "timeline_check", field: "proposed_timeline", ...mismatch, value: JSON.stringify([intake.proposed_timeline, work]) });
  for (const { rule, message } of timelineWarnings(intake.proposed_timeline, day)) {
    // One question about the same short time is enough.
    if (rule === "very_short" && mismatch?.rule === "scope_short") continue;
    result.push({ kind: "timeline_check", field: "proposed_timeline", rule, value: intake.proposed_timeline, message });
  }
  const price = priceValue(intake.estimated_pricing);
  for (const { rule, message } of priceWarnings(intake.estimated_pricing)) {
    const note = rule.startsWith("note_");
    result.push({ kind: "price_check", field: note ? "pricing_note" : "price", rule, value: note ? `${price} ${intake.estimated_pricing.note}` : price, message });
  }
  return result;
}

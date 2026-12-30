import { z } from "zod";
import { currencies, formatAmount, formatMoney } from "./money";
import type { Intake, Pricing } from "./validate";

export type StoredIntake = Intake & { salesperson_name: string };

const text = z.string().catch("");
const amount = z.number().int().positive().nullable().catch(null);
const unknownPrice: Pricing = { type: null, currency: null, min_minor: null, max_minor: null, note: "" };
const storedSchema = z.object({
  client_name: text, company_name: text, client_email: text, date_of_call: text, salesperson_name: text,
  client_needs_summary: text, project_scope: text, goals_and_objectives: text, recommended_services: text, proposed_timeline: text,
  estimated_pricing: z.object({
    type: z.enum(["fixed", "range"]).nullable().catch(null), currency: z.enum(currencies).nullable().catch(null),
    min_minor: amount, max_minor: amount, note: text,
  }).catch(unknownPrice),
});

/** Reads saved details. Anything an older version lacks is shown as not known. */
export const readStoredIntake = (value: unknown): StoredIntake => storedSchema.parse(value ?? {});

/** The price in words, saying which parts are not known. Null when nothing was recorded. */
export function describePricing({ type, currency, min_minor, max_minor }: Pricing): string | null {
  const show = (minor: number | null) => (minor === null ? "not known" : currency ? formatMoney(minor, currency) : formatAmount(minor));
  if (min_minor === null && max_minor === null) return currency ? `Amount not known (${currency})` : null;
  const amounts = type === "range" ? `${show(min_minor)} to ${show(max_minor)}` : show(min_minor);
  return currency ? `${amounts} (${currency})` : `${amounts} (currency not known)`;
}

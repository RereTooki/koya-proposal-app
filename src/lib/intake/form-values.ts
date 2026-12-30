import { cleanText, labels, type Intake, type IntakeField } from "./validate";
import { formatAmount } from "./money";

/** What is typed in the form, before it is checked. */
export type Values = Record<IntakeField, string>;

export const blankValues: Values = {
  client_name: "", company_name: "", client_email: "", date_of_call: "", client_needs_summary: "", project_scope: "",
  goals_and_objectives: "", recommended_services: "", proposed_timeline: "", price_type: "", currency: "", price_min: "", price_max: "", pricing_note: "",
};

export function toFormValues({ estimated_pricing: price, ...intake }: Intake): Values {
  const amount = (minor: number | null) => (minor === null ? "" : formatAmount(minor));
  return {
    client_name: intake.client_name, company_name: intake.company_name, client_email: intake.client_email, date_of_call: intake.date_of_call,
    client_needs_summary: intake.client_needs_summary, project_scope: intake.project_scope, goals_and_objectives: intake.goals_and_objectives,
    recommended_services: intake.recommended_services, proposed_timeline: intake.proposed_timeline,
    price_type: price.type ?? "", currency: price.currency ?? "", price_min: amount(price.min_minor),
    price_max: price.type === "fixed" ? "" : amount(price.max_minor), pricing_note: price.note,
  };
}

/** Amounts that are hidden by the chosen price type are not sent. */
export function visibleValues(values: Values): Values {
  if (values.price_type === "") return { ...values, currency: "", price_min: "", price_max: "" };
  return values.price_type === "fixed" ? { ...values, price_max: "" } : values;
}

// The parts of a price only make sense together, so they are compared and chosen as one.
const priceGroup = ["price_type", "currency", "price_min", "price_max"] as const;
const groups: readonly (readonly IntakeField[])[] = [
  priceGroup, ...(Object.keys(blankValues) as IntakeField[]).filter((name) => !(priceGroup as readonly string[]).includes(name)).map((name) => [name]),
];
const pick = (values: Values, names: readonly IntakeField[]) => Object.fromEntries(names.map((name) => [name, values[name]])) as Partial<Values>;
const same = (a: Values, b: Values, names: readonly IntakeField[]) => {
  const [left, right] = [visibleValues(a), visibleValues(b)];
  return names.every((name) => cleanText(left[name]) === cleanText(right[name]));
};

export const hasChanges = (values: Values, base: Values) => groups.some((names) => !same(values, base, names));

/** The other version's text for something both people changed. The key is the first field's name. */
export type Conflicts = Partial<Record<IntakeField, Partial<Values>>>;

/**
 * Combines unsaved changes with a version saved by someone else. Something only one person
 * changed keeps that change. Something both changed keeps my text and is listed as a conflict.
 * A choice that was still open stays open, even if the newest version did not touch it again.
 */
export function mergeLatest(base: Values, mine: Values, latest: Values, open: Conflicts = {}): { values: Values; conflicts: Conflicts } {
  let values = { ...latest };
  const conflicts: Conflicts = {};
  for (const names of groups) {
    if ((same(mine, base, names) && !(names[0]! in open)) || same(mine, latest, names)) continue;
    values = { ...values, ...pick(mine, names) };
    if (!same(latest, base, names) || names[0]! in open) conflicts[names[0]!] = pick(latest, names);
  }
  return { values, conflicts };
}

/** Text for comparing one conflict side by side. */
export function describeChoice(name: IntakeField, values: Partial<Values>): string {
  if (name !== "price_type") return values[name] || "Left blank";
  if (!values.price_type) return "Not known yet";
  const amounts = values.price_type === "range" ? `${values.price_min || "not known"} to ${values.price_max || "not known"}` : values.price_min || "not known";
  return `${values.price_type === "range" ? "Range" : "Fixed"}: ${amounts} (${values.currency || "currency not known"})`;
}
export const choiceLabel = (name: IntakeField) => labels[name];

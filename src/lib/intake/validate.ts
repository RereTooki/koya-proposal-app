import { z } from "zod";
import { checkCallDate } from "./dates";
import { currencies, parseMoney, type Currency } from "./money";
import { nameProblem } from "./names";
import { timelineProblem } from "./timeline";
import { detailWarnings } from "./warnings";
import { emailSuggestion } from "@/lib/email/typos";

/**
 * The rules for the intake form. The browser and the server both call validateIntake.
 * The browser's result is only for quick feedback: the server's decides what is saved.
 */
const textFields = {
  client_name: { label: "Client name", max: 120 },
  company_name: { label: "Company name", max: 120 },
  client_email: { label: "Client email", max: 254 },
  date_of_call: { label: "Date of call", max: 10 },
  client_needs_summary: { label: "Summary of the client's needs", max: 5000 },
  project_scope: { label: "Project scope", max: 5000 },
  goals_and_objectives: { label: "Goals and objectives", max: 3000 },
  recommended_services: { label: "Recommended services", max: 3000 },
  proposed_timeline: { label: "Proposed timeline", max: 200 },
  pricing_note: { label: "Pricing note", max: 500 },
} as const;
const priceFields = ["price_type", "currency", "price_min", "price_max"] as const;

type TextField = keyof typeof textFields;
export type IntakeField = TextField | (typeof priceFields)[number];
export type FieldMessages = Partial<Record<IntakeField, string>>;

/** Null means "not known yet". Nothing is ever filled in for the salesperson. */
export type Pricing = {
  type: "fixed" | "range" | null;
  currency: Currency | null;
  min_minor: number | null;
  max_minor: number | null;
  note: string;
};
export type Intake = Record<Exclude<TextField, "pricing_note">, string> & { estimated_pricing: Pricing };

export type IntakeResult =
  | { ok: true; intake: Intake; warnings: FieldMessages }
  | { ok: false; errors: FieldMessages; warnings: FieldMessages };

export const labels: Record<IntakeField, string> = {
  ...(Object.fromEntries(Object.entries(textFields).map(([name, { label }]) => [name, label])) as Record<TextField, string>),
  price_type: "Price", currency: "Currency", price_min: "Lowest price", price_max: "Highest price",
};
export const limits = Object.fromEntries(Object.entries(textFields).map(([name, { max }]) => [name, max])) as Record<TextField, number>;

// Spaces of every kind, including the invisible ones that trim() leaves behind.
const outerSpace = /^[\s\u200B-\u200D\u2060]+|[\s\u200B-\u200D\u2060]+$/g;

/** Text as it will be saved. Forms send line breaks as two characters, which would otherwise count twice. */
export const cleanText = (text: string) => text.replaceAll("\r\n", "\n").replace(outerSpace, "");

const fieldNames = [...Object.keys(textFields), ...priceFields] as IntakeField[];
const isText = z.string();

export function validateIntake(input: Readonly<Record<string, unknown>>, now = new Date()): IntakeResult {
  const errors: FieldMessages = {};
  const warnings: FieldMessages = {};
  const text = {} as Record<IntakeField, string>;

  for (const name of fieldNames) {
    // A missing field counts as blank. A file or an object in place of text is refused.
    const parsed = isText.safeParse(input[name] ?? "");
    text[name] = parsed.success ? cleanText(parsed.data) : "";
    if (!parsed.success) errors[name] = "Enter text here.";
    // The database cannot store these, so they would otherwise fail later with a vague message.
    else if (text[name].includes("\0") || !text[name].isWellFormed()) errors[name] = "This contains a character that cannot be saved. Retype it.";
  }

  for (const name of ["client_name", "company_name"] as const) {
    text[name] = text[name].replace(/\s+/g, " ");
    if (!text[name]) errors[name] ??= `${textFields[name].label} is required.`;
    const problem = text[name] && nameProblem(text[name], textFields[name].label);
    if (problem) errors[name] ??= problem;
  }
  for (const [name, { label, max }] of Object.entries(textFields) as [TextField, { label: string; max: number }][]) {
    const { length } = text[name];
    if (name !== "date_of_call" && length > max) {
      errors[name] ??= `${label} must be ${max.toLocaleString("en-GB")} characters or fewer. It has ${length.toLocaleString("en-GB")}.`;
    }
  }
  if (text.client_email && !z.email().safeParse(text.client_email).success) {
    errors.client_email ??= "Enter one valid email address, such as name@company.com.";
  }
  // Never corrected for the person: an unusual domain may be right.
  const suggestion = emailSuggestion(text.client_email);
  if (suggestion) warnings.client_email = `Did you mean ${suggestion}? Check the address. It is saved exactly as typed.`;
  const timeline = timelineProblem(text.proposed_timeline);
  if (timeline) errors.proposed_timeline ??= timeline;
  if (text.date_of_call) {
    const { error, warning } = checkCallDate(text.date_of_call, now);
    if (error) errors.date_of_call ??= error;
    if (warning) warnings.date_of_call = warning;
  }

  const pricing = readPricing(text, errors);
  if (Object.keys(errors).length > 0) return { ok: false, errors, warnings };
  const intake: Intake = {
    client_name: text.client_name,
    company_name: text.company_name,
    client_email: text.client_email,
    date_of_call: text.date_of_call,
    client_needs_summary: text.client_needs_summary,
    project_scope: text.project_scope,
    goals_and_objectives: text.goals_and_objectives,
    recommended_services: text.recommended_services,
    proposed_timeline: text.proposed_timeline,
    estimated_pricing: pricing,
  };
  // These can be saved. They must be corrected or explained before submission.
  for (const { field, message } of detailWarnings(intake, now)) {
    const name = field === "price" ? "price_min" : field as IntakeField;
    warnings[name] = warnings[name] ? `${warnings[name]} ${message}` : message;
  }
  return { ok: true, warnings, intake };
}

/** Part of a price may be saved in a draft. A contradiction is refused rather than guessed at. */
function readPricing(text: Record<IntakeField, string>, errors: FieldMessages): Pricing {
  const amount = (name: "price_min" | "price_max") => {
    if (!text[name]) return null;
    const result = parseMoney(text[name]);
    if (result.ok) return result.minor;
    errors[name] ??= result.error;
    return null;
  };
  const type = text.price_type === "fixed" || text.price_type === "range" ? text.price_type : null;
  const currency = currencies.find((code) => code === text.currency) ?? null;
  const min = amount("price_min");
  const max = amount("price_max");

  if (text.currency && !currency) errors.currency ??= `Choose one of ${currencies.join(", ")}.`;
  if (text.price_type && !type) errors.price_type ??= "Choose a fixed price or a price range.";
  else if (!type && (text.price_min || text.price_max)) errors.price_type ??= "Choose a fixed price or a price range, or clear the amount.";
  if (type === "fixed" && text.price_max) errors.price_max ??= "A fixed price has one amount. Clear this, or choose a price range.";
  if (type === "range" && min !== null && max !== null && min > max) {
    errors.price_max ??= "The highest price must not be lower than the lowest price.";
  }
  return { type, currency, min_minor: min, max_minor: type === "fixed" ? min : max, note: text.pricing_note };
}

export type MissingItem = Exclude<keyof Intake, "estimated_pricing"> | "price";

const neededToGenerate = ["client_needs_summary", "project_scope"] as const;
const neededToSubmit = [
  ...neededToGenerate, "client_email", "date_of_call", "goals_and_objectives", "recommended_services", "proposed_timeline",
] as const;

/** What a saved draft still lacks. A price counts only with a currency and every amount. */
export function missingItems(intake: Intake, step: "generate" | "submit"): MissingItem[] {
  if (step === "generate") return neededToGenerate.filter((name) => !intake[name]);
  const { type, currency, min_minor, max_minor } = intake.estimated_pricing;
  const priced = type && currency && min_minor !== null && max_minor !== null;
  return [...neededToSubmit.filter((name) => !intake[name]), ...(priced ? [] : ["price" as const])];
}

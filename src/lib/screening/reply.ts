import { z } from "zod";
import type { NarrativeField } from "@/lib/intake/quality";
import { decisions, topicNames, type Decision, type FieldScreenings } from "./advice";

/** The shape Claude is held to. The reply is still checked below, because the shape alone does not make it true. */
export const screeningSchema = (fields: readonly NarrativeField[]) => {
  const decision = { type: "string", enum: [...decisions] };
  const field = {
    type: "object", additionalProperties: false, required: ["reason", "evidence", "decision", "suggestions"],
    properties: {
      // In this order, so that the meaning is put into words before the decision is made.
      reason: { type: "string", description: "One short sentence." },
      evidence: { type: "array", items: { type: "string" }, description: "One exact piece of this field." },
      decision,
      suggestions: { type: "array", items: { type: "string", enum: [...topicNames] } },
    },
  };
  return {
    type: "object", additionalProperties: false, required: ["fields", "overall"],
    properties: { fields: { type: "object", additionalProperties: false, required: [...fields], properties: Object.fromEntries(fields.map((name) => [name, field])) }, overall: decision },
  };
};

const fieldReply = z.strictObject({
  decision: z.enum(decisions),
  reason: z.string().trim().min(1).max(600),
  evidence: z.array(z.string().max(1000)).min(1).max(6),
  suggestions: z.array(z.enum(topicNames)).max(topicNames.length),
});

export const worst = (all: Decision[]): Decision => (all.includes("reject") ? "reject" : all.includes("clarify") ? "clarify" : "accept");
const same = (text: string) => text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Reads a reply, or returns null when it cannot be trusted: not JSON, a field missing or added, an unknown decision, an
 * overall decision that does not match, or no evidence that is really in the field. Null is never an acceptance.
 */
export function readScreening(written: string, asked: Partial<Record<NarrativeField, string>>): FieldScreenings | null {
  let value: unknown;
  try {
    value = JSON.parse(written);
  } catch {
    return null;
  }
  const names = Object.keys(asked) as NarrativeField[];
  const read = z.strictObject({ fields: z.strictObject(Object.fromEntries(names.map((name) => [name, fieldReply]))), overall: z.enum(decisions) }).safeParse(value);
  if (!read.success) return null;
  const fields: FieldScreenings = {};
  for (const name of names) {
    const found = read.data.fields[name] as z.infer<typeof fieldReply>;
    const text = same(asked[name]!);
    const evidence = found.evidence.map((quote) => quote.trim()).filter((quote) => same(quote) !== "" && text.includes(same(quote))).map((quote) => [...quote].slice(0, 200).join(""));
    if (evidence.length === 0) return null;
    fields[name] = { decision: found.decision, reason: [...found.reason].slice(0, 300).join(""), evidence: evidence.slice(0, 2),
      suggestions: found.decision === "accept" ? [] : [...new Set(found.suggestions)].slice(0, 3) };
  }
  return worst(Object.values(fields).map((field) => field.decision)) === read.data.overall ? fields : null;
}

import { z } from "zod";
import { cleanText } from "@/lib/intake/validate";
import { claudeParts, type ClaudePart, type ClaudeText } from "./sections";

/** Characters. The API accepts a length limit but does not enforce it, so it is checked here. */
export const partLimits: Record<ClaudePart, number> = {
  introduction: 3000, project_scope: 5000, recommended_approach: 5000, deliverables: 5000, next_steps: 3000,
};

/** Sent to Claude. */
export const outputSchema = {
  type: "object",
  properties: Object.fromEntries(claudeParts.map((part) => [part, { type: "string" }])),
  required: [...claudeParts],
  additionalProperties: false,
};

// Line breaks and tabs are ordinary text. Other control characters are not.
const unsafe = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const part = (max: number) =>
  z.string().transform(cleanText).pipe(z.string().min(1).max(max).refine((text) => !unsafe.test(text) && text.isWellFormed()));

const replySchema = z.strictObject(Object.fromEntries(claudeParts.map((name) => [name, part(partLimits[name])])) as Record<ClaudePart, ReturnType<typeof part>>);

/** Null unless the reply is exactly the five parts, each filled in and within its limit. */
export function readReply(text: string): ClaudeText | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = replySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

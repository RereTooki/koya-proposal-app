import { z } from "zod";
import { cleanText } from "@/lib/intake/validate";
import { partLimits, type ClaudePart } from "./parts";
import type { ClaudeText } from "./sections";

/** Sent to Claude. It allows the requested parts and nothing else. */
export const outputSchema = (parts: readonly ClaudePart[]) => ({
  type: "object",
  properties: Object.fromEntries(parts.map((part) => [part, { type: "string" }])),
  required: [...parts],
  additionalProperties: false,
});

// Line breaks and tabs are ordinary text. Other control characters are not.
const unsafe = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const part = (max: number) =>
  z.string().transform(cleanText).pipe(z.string().min(1).max(max).refine((text) => !unsafe.test(text) && text.isWellFormed()));

const textSchema = (parts: readonly ClaudePart[]) => z.strictObject(Object.fromEntries(parts.map((name) => [name, part(partLimits[name])])));

/** Text a person typed for these parts. Null if a part is missing, extra, empty or too long. */
export function readParts(value: unknown, parts: readonly ClaudePart[]): Partial<ClaudeText> | null {
  const parsed = textSchema(parts).safeParse(value);
  return parsed.success ? (parsed.data as Partial<ClaudeText>) : null;
}

/** Null unless the reply is exactly the requested parts, each filled in and within its limit. */
export function readReply(text: string, parts: readonly ClaudePart[]): Partial<ClaudeText> | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return readParts(value, parts);
}

import { z } from "zod";
import { cleanText } from "@/lib/intake/validate";
import { partLimits, type ClaudePart } from "./parts";
import type { ClaudeText } from "./sections";
import { conflictTopics, type Evidence } from "./sources";

/** Sent to Claude. It allows the requested parts and nothing else. */
export function outputSchema(parts: readonly ClaudePart[], withDocuments = false) {
  const text = { type: "string" };
  const object = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  const list = (items: object) => ({ type: "array", items });
  return object({
    ...Object.fromEntries(parts.map((part) => [part, text])),
    ...(withDocuments && {
      sources: list(object({ part: { type: "string", enum: [...parts] }, document: text, claim: text, quote: text })),
      conflicts: list(object({ details: text, documents: list(text), field: { type: "string", enum: [...conflictTopics] }, call_detail: text, quote: text })),
    }),
  });
}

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

const shown = (max: number) => z.string().transform((text) => cleanText(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").toWellFormed().slice(0, max));
const evidenceSchema = (parts: readonly ClaudePart[]) => z.strictObject({
  sources: z.array(z.strictObject({ part: z.enum(parts as [ClaudePart, ...ClaudePart[]]), document: shown(20), claim: shown(500), quote: shown(600) })).max(100),
  conflicts: z.array(z.strictObject({
    details: shown(600), documents: z.array(shown(20)).max(10), field: z.enum(conflictTopics), call_detail: shown(600), quote: shown(600),
  })).max(20),
});

/** As readReply, for a request that included documents. Their account is kept apart from the text. */
export function readDocumentReply(text: string, parts: readonly ClaudePart[]): { text: Partial<ClaudeText>; evidence: Evidence } | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { sources, conflicts, ...rest } = value as Record<string, unknown>;
  const words = readParts(rest, parts);
  const evidence = evidenceSchema(parts).safeParse({ sources, conflicts });
  if (!words || !evidence.success) return null;
  return { text: words, evidence: { sources: evidence.data.sources.slice(0, 20), conflicts: evidence.data.conflicts } };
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

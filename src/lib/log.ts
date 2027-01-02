// Diagnostic logging for whoever runs the app. It is not the business record: that is the permanent
// audit history in the database. Server code only, because it writes files.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type Level = "info" | "warn" | "error";
export type Fields = Record<string, unknown>;

/**
 * Only these fields are written. Anything else is replaced, so a whole record, request or error
 * object passed in by mistake cannot put its contents in a log.
 */
const allowed = new Set([
  "outcome", "code", "errorName", "durationMs", "status", "attempt", "role", "action", "decision", "section", "model",
  "proposalId", "versionId", "version", "materialId", "runId", "screeningId", "exportId", "linkId", "deliveryId", "requestRef",
  "fileType", "sizeBytes", "inputTokens", "outputTokens", "costMicros", "eventType", "attached", "httpStatus",
  "route", "routeType", "digest", "missing", "node", "mode", "claudeConfigured", "emailConfigured", "cronConfigured",
  // Holds counts only, from the daily task.
  "changed",
]);

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// No spaces, "@", "?", "#" or "=", so sentences, addresses, links with secrets and connection strings do not pass.
const plainWord = /^[A-Za-z0-9_.:\-/[\]]{1,64}$/;
const secretStart = /^(sk-|sk_|sb_|re_|whsec_|eyJ|Bearer)|:\/\//;
const settingName = /^[A-Z][A-Z0-9_]*$/;
// Long runs of letters and digits are keys and tokens far more often than they are anything useful.
const longRun = /[A-Za-z0-9_-]{32,}/;
export const REDACTED = "[redacted]";

function safeString(value: string): string {
  if (uuid.test(value) || settingName.test(value)) return value;
  return plainWord.test(value) && !secretStart.test(value) && !longRun.test(value) && !/\d{7,}/.test(value) ? value : REDACTED;
}

function clean(value: unknown, depth: number, counts: boolean): unknown {
  if (value === null || value === undefined || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return safeString(value);
  // Never the message or the stack: either can quote what a person typed or a secret.
  if (value instanceof Error) return { errorName: safeString(value.name), code: safeString(String((value as { code?: unknown }).code ?? "none")) };
  if (depth >= 3 || typeof value !== "object") return REDACTED;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => clean(item, depth + 1, counts));
  return cleanFields(value as Fields, depth + 1, counts);
}

function cleanFields(fields: Fields, depth = 0, counts = false): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    // A key that is not an ordinary name could itself be data.
    if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(key) || value === undefined) continue;
    // Next.js's own error reference is a number, which would otherwise look like a phone number.
    if (key === "digest" && typeof value === "string" && /^\d{1,20}$/.test(value)) out[key] = value;
    else if (allowed.has(key)) out[key] = clean(value, depth, counts || key === "changed");
    else if (counts && typeof value === "number") out[key] = value;
    else out[key] = REDACTED;
  }
  return out;
}

type Context = { requestId: string; notes: Fields };
const context = new AsyncLocalStorage<Context>();

/** Where the file is written. Vercel's disk is read-only and temporary, so there the console is the log. */
export function logFile(env: Record<string, string | undefined> = process.env): string | null {
  if (env.VERCEL) return null;
  return path.join(env.LOG_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "logs"), "app.log");
}

let fileFailed = false;

/** Writes one line of JSON. Logging must never break the work being logged, so nothing here throws. */
export function log(level: Level, event: string, fields: Fields = {}): void {
  try {
    const current = context.getStore();
    const line = JSON.stringify({
      time: new Date().toISOString(), level, event: safeString(event),
      ...(current && { requestId: current.requestId }), ...cleanFields(fields),
    });
    console[level](line);
    const file = logFile();
    if (!file) return;
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      appendFileSync(file, `${line}\n`, "utf8");
    } catch (error) {
      // Said once, not on every line.
      if (!fileFailed) console.warn(JSON.stringify({ time: new Date().toISOString(), level: "warn", event: "log.file_unavailable", code: safeString(String((error as { code?: unknown }).code ?? "unknown")) }));
      fileFailed = true;
    }
  } catch {
    // Nothing useful can be done, and the operation being logged must carry on.
  }
}

/** Adds to the line that closes the current operation, for example the error code found deeper down. */
export function note(fields: Fields): void {
  const current = context.getStore();
  if (current) Object.assign(current.notes, fields);
}

type Outcome = { ok?: boolean; status?: number } | void | null | undefined;

/** A result of `{ ok: false }` or an HTTP status of 400 or more is a failure. */
function failed(result: Outcome) {
  return !!result && (result.ok === false || (typeof result.status === "number" && result.status >= 400));
}

/**
 * Runs one operation under its own request ID and writes one line saying how it ended and how long it
 * took. The result and any error pass through unchanged.
 */
export async function operation<T>(event: string, fields: Fields, run: () => Promise<T>): Promise<T> {
  const current: Context = { requestId: context.getStore()?.requestId ?? randomUUID(), notes: {} };
  return context.run(current, async () => {
    const started = performance.now();
    const done = (level: Level, more: Fields) => log(level, event, { ...fields, ...current.notes, ...more, durationMs: Math.round(performance.now() - started) });
    try {
      const result = await run();
      const outcome = result as Outcome;
      const bad = failed(outcome);
      done(bad ? "warn" : "info", {
        outcome: bad ? "failed" : "ok",
        ...(bad && !current.notes.code && { code: "REFUSED" }),
        ...(typeof outcome?.status === "number" && { httpStatus: outcome.status }),
      });
      return result;
    } catch (error) {
      done("error", { outcome: "error", errorName: error instanceof Error ? error.name : "unknown" });
      throw error;
    }
  });
}

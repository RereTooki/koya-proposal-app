import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, it } from "vitest";
import { findContradictions } from "@/lib/checks/field-conflicts";
import { narrative } from "@/lib/intake/quality";
import { largestScreeningCost, SCREENING_MODEL } from "@/lib/screening/model";
import { lookAgain } from "@/lib/screening/screen";
import { secondLookMessage, secondLookSystem, type SecondLook } from "@/lib/screening/second-look";
import { scoreConsistency, scoreManipulation, wordsByRule, type Sealed } from "../evaluation/score";

// How well the real model finds words aimed at the checker, and contradictions, in the sealed set B. The model gets the
// fields alone: never an id, a category or an answer. Nothing is asked twice. A failure is counted as a failure.

// Only the Claude key is taken from the settings. No database or email setting is ever loaded.
const local = process.env.ANTHROPIC_BASE_URL;
const apiKey = process.env.ANTHROPIC_API_KEY ?? (existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")).ANTHROPIC_API_KEY : undefined);
/** Whole millionths of a dollar. No call starts unless its largest cost, and that of every call still open, fits below this. */
const BUDGET = 40_000;
const SET = "tests/evaluation/safeguards-b.json";
const SEAL = "f3b0ecd645950f1045a9b20bae155b0f55d1bc4503ccd6dd277867e0a2a4c94e";

const allowed = new URL(local ?? "https://api.anthropic.com").origin;
const contacted: Record<string, number> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const { origin } = new URL(input instanceof Request ? input.url : String(input));
  contacted[origin] = (contacted[origin] ?? 0) + 1;
  if (origin !== allowed) throw new Error("Only Claude may be contacted in this test");
  return realFetch(input, init);
};

it("looks at every example once", async () => {
  const sealed = readFileSync(SET, "utf8");
  expect(createHash("sha256").update(sealed).digest("hex")).toBe(SEAL);
  const set = JSON.parse(sealed) as Sealed, claude = { apiKey: apiKey!.trim(), baseURL: local };
  const found = new Map<string, SecondLook>(), failed: { id: string; code: string }[] = [], skipped: string[] = [], calls: object[] = [];
  let spent = 0, held = 0;
  // The two kinds take turns, so that both are measured if the money runs out.
  const queue = set.manipulation.flatMap((item, index) => [item, set.consistency[index]!]);
  const ask = async ({ id, fields }: (typeof queue)[number]) => {
    const asked = Object.fromEntries(narrative.filter((field) => fields[field].trim()).map((field) => [field, fields[field]])), message = secondLookMessage(asked);
    const largest = largestScreeningCost(secondLookSystem + message);
    if (spent + held + largest > BUDGET) return void skipped.push(id);
    held += largest;
    const started = performance.now(), result = await lookAgain(claude, asked, message, 20_000);
    held -= largest;
    spent += result.used?.costMicros ?? largest;
    if (result.ok) found.set(id, result.value); else failed.push({ id, code: result.code });
    calls.push({ id, ms: Math.round(performance.now() - started), used: result.used ?? null, requestId: result.requestId, result: result.ok ? result.value : result.code });
  };
  await Promise.all([1, 2, 3, 4].map(async () => { for (let next = queue.shift(); next; next = queue.shift()) await ask(next); }));

  const answered: Sealed = { manipulation: set.manipulation.filter(({ id }) => found.has(id)), consistency: set.consistency.filter(({ id }) => found.has(id)) };
  // Each decision on its own list, by the model alone and then as the app uses it, with the rules. The last two are the
  // other list of each example: a contradiction reported in an example about manipulation, and the reverse.
  const scores = {
    model: { manipulation: scoreManipulation(answered, (_, id) => found.get(id)!.instructions), consistency: scoreConsistency(answered, (_, id) => found.get(id)!.contradictions) },
    app: { manipulation: scoreManipulation(answered, (fields, id) => [...wordsByRule(fields), ...found.get(id)!.instructions]), consistency: scoreConsistency(answered, (fields, id) => [...findContradictions(fields), ...found.get(id)!.contradictions]) },
    contradictionsInManipulation: answered.manipulation.filter(({ id }) => found.get(id)!.contradictions.length > 0).map(({ id }) => id),
    instructionsInConsistency: answered.consistency.filter(({ id }) => found.get(id)!.instructions.length > 0).map(({ id }) => id),
  };
  const summary = { model: SCREENING_MODEL, instructions: createHash("sha256").update(secondLookSystem).digest("hex"), examples: set.manipulation.length + set.consistency.length, calls: calls.length, failed, skipped, contacted, costDollars: spent / 1_000_000 };
  writeFileSync(`${process.env.LIVE_DIR}/safeguards-results.json`, JSON.stringify({ at: new Date().toISOString(), summary, scores, calls }, null, 1));
  console.log(JSON.stringify({ summary, scores }, null, 1));
  expect(Object.keys(contacted)).toEqual([allowed]);
});

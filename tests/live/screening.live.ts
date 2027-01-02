import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, it } from "vitest";
import { detailProblems, narrative, type NarrativeField } from "@/lib/intake/quality";
import type { Decision } from "@/lib/screening/advice";
import { largestScreeningCost, SCREENING_MODEL } from "@/lib/screening/model";
import { screeningMessage, screeningSystem } from "@/lib/screening/prompt";
import { askAboutDetails } from "@/lib/screening/screen";
import { examples, type Example } from "./screening-examples";
import { unseenOrder } from "./unseen-run";

// How well the real model judges meaning, with the app's own request, model and reading of the reply. Nothing is repeated
// after a failure. The free rules are only noted beside each example, so that the model is measured on its own.

// Only the Claude key is taken from the settings. No database or email setting is ever loaded.
const local = process.env.ANTHROPIC_BASE_URL;
const apiKey = process.env.ANTHROPIC_API_KEY ?? (existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")).ANTHROPIC_API_KEY : undefined);
/** Which set to ask about: LIVE_SET=unseen for the second evaluation. */
const second = process.env.LIVE_SET === "unseen";
/** Whole millionths of a dollar. No call starts unless its largest cost, and that of every call still open, fits below this. */
const BUDGET = second ? 15_000 : 50_000;
/** The second and third answers are asked for only while spending is under this. */
const REPEATS_UNTIL = 38_000;

// Every request passes here. Anything but Claude, or the pretend Claude of a dry run, is refused.
const allowed = new URL(local ?? "https://api.anthropic.com").origin;
const contacted: Record<string, number> = {};
const replies = new AsyncLocalStorage<{ status?: number; raw?: string }>();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const { origin } = new URL(input instanceof Request ? input.url : String(input));
  contacted[origin] = (contacted[origin] ?? 0) + 1;
  if (origin !== allowed) throw new Error("Only Claude may be contacted in this test");
  const response = await realFetch(input, init);
  const kept = replies.getStore();
  if (kept) Object.assign(kept, { status: response.status, raw: await response.clone().text() });
  return response;
};

it("judges every example, field by field", async () => {
  const claude = { apiKey: apiKey!.trim(), baseURL: local };
  const results: object[] = [];
  const skipped: string[] = [];
  let spent = 0, held = 0;

  const ask = async (example: Example, round: number) => {
    const asked = example.fields, message = screeningMessage(asked), largest = largestScreeningCost(screeningSystem + message);
    if (spent + held + largest > BUDGET || (!second && round > 1 && spent + held > REPEATS_UNTIL)) return void skipped.push(`${example.id} (${round})`);
    held += largest;
    const kept: { status?: number; raw?: string } = {}, started = performance.now();
    const result = await replies.run(kept, () => askAboutDetails(claude, asked, message, 20_000));
    held -= largest;
    spent += result.used?.costMicros ?? largest;
    const free = detailProblems(Object.fromEntries(narrative.map((field) => [field, asked[field] ?? ""])) as Record<NarrativeField, string>).map(({ field }) => field);
    results.push({
      id: example.id, round, group: example.group, error: result.ok ? null : result.code, ms: Math.round(performance.now() - started), requestId: result.requestId, used: result.used ?? null,
      fields: Object.fromEntries((Object.keys(asked) as NarrativeField[]).map((field) => {
        const found = result.ok ? result.fields[field]! : null;
        return [field, { text: asked[field], category: example.categories?.[field], expected: example.expected[field], got: (found?.decision ?? null) as Decision | null, refusedFree: free.includes(field), reason: found?.reason, evidence: found?.evidence, suggestions: found?.suggestions }];
      })),
      // Kept for examining a reply that the app refused.
      ...(!result.ok && { status: kept.status, raw: kept.raw?.slice(0, 6000) }),
    });
  };
  const run = async (queue: [Example, number][]) => {
    // One at a time under the small budget, so that no money is held for calls still open.
    await Promise.all((second ? [1] : [1, 2, 3, 4]).map(async () => { for (let next = queue.shift(); next; next = queue.shift()) await ask(...next); }));
  };
  if (second) await run([...unseenOrder]);
  else await run(examples.map((example) => [example, 1]));
  if (!second) await run([2, 3].flatMap((round) => examples.filter(({ repeat }) => repeat).map((example): [Example, number] => [example, round])));

  const summary = { model: SCREENING_MODEL, examples: second ? unseenOrder.length : examples.length, calls: results.length, skipped, contacted, costDollars: spent / 1_000_000 };
  writeFileSync(`${process.env.LIVE_DIR}/${second ? "unseen" : "screening"}-results.json`, JSON.stringify({ at: new Date().toISOString(), summary, results }, null, 1));
  console.log(summary);
  expect(Object.keys(contacted)).toEqual([allowed]);
});

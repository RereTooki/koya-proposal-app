import "server-only";
import type { CurrentUser } from "@/lib/auth";
import { nameContradiction, ruleContradictions, type FoundContradiction } from "@/lib/checks/details";
import { AppError } from "@/lib/errors";
import { claudeClient, type ClaudeSettings } from "@/lib/generation/claude";
import { classifyError, type FailureCode } from "@/lib/generation/failures";
import { callDatabase } from "@/lib/generation/runs";
import { narrative, type NarrativeField } from "@/lib/intake/quality";
import { cleanText, labels, type Intake } from "@/lib/intake/validate";
import { log } from "@/lib/log";
import { asInstruction, instructionMessage, type Instruction } from "@/lib/manipulation/detect";
import { createAdminClient } from "@/lib/supabase/admin";
import { adviceFrom, type Advice, type FieldScreenings } from "./advice";
import { largestScreeningCost, SCREENING_MAX_TOKENS, SCREENING_MODEL, SCREENING_SECONDS, screeningCost } from "./model";
import { screeningMessage, screeningSystem } from "./prompt";
import { readScreening, screeningSchema, worst } from "./reply";
import { readSecondLook, secondLookMessage, secondLookSchema, secondLookSystem, type SecondLook } from "./second-look";

export type ScreeningReply =
  /** The details mean something, and nothing in them is aimed at the checker. Contradictions are for a person to settle. */
  | { ok: true; contradictions: FoundContradiction[] }
  /** Words aimed at the checker or the writer. This is not a judgement of the requirement beside them. */
  | { ok: false; code: "INSTRUCTIONS_FOUND"; message: string; instructions: Instruction[]; advice?: Advice[] }
  | { ok: false; code: "DETAILS_UNCLEAR" | "DETAILS_INCOMPLETE"; message: string; advice: Advice[]; instructions?: undefined }
  /** No answer that can be trusted. Nothing may be generated or submitted. */
  | { ok: false; code: string; message: string; advice?: undefined; instructions?: undefined };

const again = "Nothing was generated or submitted, and your details are saved.";
const setUp = new Set<FailureCode>(["not_configured", "invalid_key", "spending_limit", "request_rejected", "unexpected_model"]);
const failedMessage = (code: FailureCode) => setUp.has(code)
  ? `The details could not be checked, because the checking service is not available to this application. ${again} Contact the administrator.`
  : code === "refused" ? `The details could not be checked. ${again} Look for sensitive content in them, then try again.`
  : code === "rate_limited" || code === "overloaded" ? `The checking service is busy, so the details could not be checked. ${again} Wait a minute, then try again.`
  : `The details could not be checked just now. ${again} Try again in a minute.`;

type Started = { screening_id: string; outcome: "started" | "running" | "cached"; status: string; fields: FieldScreenings | null };
type Used = { inputTokens: number; outputTokens: number; costMicros: number };
type Asked = Partial<Record<NarrativeField, string>>;
type Result<T> = { requestId?: string; used?: Used } & ({ ok: true; value: T } | { ok: false; code: FailureCode });
/** What the two other decisions found. Kept with the answer, apart from the decisions about meaning. */
export type Findings = { instructions: SecondLook["instructions"]; contradictions: FoundContradiction[] };
type Details = Pick<Intake, NarrativeField>;

const answer = (details: Details, fields: FieldScreenings | null, findings: Findings | null): ScreeningReply => {
  // An answer from before these two were looked for. The database does not accept it either.
  if (!findings) return { ok: false, code: "SCREENING_FAILED", message: failedMessage("internal_error") };
  const aimed = findings.instructions.map((item) => asInstruction(details as Intake, item));
  // A field with such words is judged for meaning again once they are gone.
  const advice = adviceFrom(fields).filter((item) => !aimed.some(({ field }) => field === item.field));
  if (aimed.length > 0) {
    return { ok: false, code: "INSTRUCTIONS_FOUND", instructions: aimed, ...(advice.length > 0 && { advice }), message: aimed.map((item) => `${labels[item.field as NarrativeField]}: ${instructionMessage(item)}`).join(" ") };
  }
  if (advice.length === 0) return { ok: true, contradictions: findings.contradictions };
  const message = advice.map((item) => `${labels[item.field]}: ${item.message}`).join(" ");
  return { ok: false, code: advice.some((item) => item.decision === "reject") ? "DETAILS_UNCLEAR" : "DETAILS_INCOMPLETE", message, advice };
};

/**
 * Makes sure that the details of this version mean something. The database keeps the answer against a hash of the exact
 * words, so the same words are checked, and paid for, once. Only a recorded acceptance returns ok. The database asks for
 * the same acceptance again before it starts a run or takes a submission.
 */
export async function screenDetails(user: CurrentUser, proposalId: string, version: number, intake: Details, claude: Omit<ClaudeSettings, "model">, timeoutMs = SCREENING_SECONDS * 1000): Promise<ScreeningReply> {
  const asked = Object.fromEntries(narrative.flatMap((field) => (cleanText(intake[field]) ? [[field, intake[field]]] : []))) as Asked;
  const message = screeningMessage(asked), second = secondLookMessage(asked);
  const begin = (repeat: boolean) => callDatabase<Started[]>("start_screening", {
    p_actor_id: user.id, p_proposal_id: proposalId, p_expected_version: version, p_model: SCREENING_MODEL, p_reserve_micros: largestScreeningCost(screeningSystem + message) + largestScreeningCost(secondLookSystem + second),
  }, repeat);

  let started: Started;
  try {
    // Not repeated: after a lost reply, this request's own check would look like someone else's.
    started = (await begin(false))[0]!;
  } catch (error) {
    if (error instanceof AppError && error.code !== "UNEXPECTED") return { ok: false, code: error.code, message: error.message };
    log("error", "screening.failed", { proposalId, code: "start_not_confirmed", outcome: "failed" });
    return { ok: false, code: "unavailable", message: failedMessage("internal_error") };
  }
  if (started.outcome === "cached") return answer(intake, started.fields, (await readAnswer(started.screening_id))?.findings ?? null);
  // A repeated click joins the check that is already running. It never pays for another one.
  if (started.outcome === "running") return joinCheck(started.screening_id, intake, timeoutMs);

  const screeningId = started.screening_id, startedAt = performance.now();
  // Two calls at once, each with one question. Neither sees the other's answer, and both must give one.
  const [meaning, look] = await Promise.all([askAboutDetails(claude, asked, message, timeoutMs), lookAgain(claude, asked, second, timeoutMs)]);
  // The cost of both. If either is not known, neither is the total.
  const used = meaning.used && look.used ? { inputTokens: meaning.used.inputTokens + look.used.inputTokens, outputTokens: meaning.used.outputTokens + look.used.outputTokens, costMicros: meaning.used.costMicros + look.used.costMicros } : undefined;
  const requestId = [meaning.requestId, look.requestId].filter(Boolean).join(" ").slice(0, 100);
  const result = !meaning.ok ? meaning : !look.ok ? look : { ok: true as const, fields: meaning.fields, findings: { instructions: look.value.instructions, contradictions: merge(intake, look.value.contradictions) } };
  const usage = { elapsed_ms: Math.round(performance.now() - startedAt), provider_request_id: requestId || null,
    input_tokens: used?.inputTokens ?? null, output_tokens: used?.outputTokens ?? null, cost_micros: used?.costMicros ?? null };
  log(result.ok ? "info" : "warn", result.ok ? "screening.completed" : "screening.failed", {
    screeningId, proposalId, version, model: SCREENING_MODEL, outcome: result.ok ? "ok" : "failed", ...(result.ok ? { decision: worst(Object.values(result.fields).map((field) => field.decision)) } : { code: result.code }),
    durationMs: usage.elapsed_ms, ...used,
  });
  try {
    if (!result.ok) {
      await callDatabase("fail_screening", { p_screening_id: screeningId, p_error_code: result.code, p_usage: usage });
      return { ok: false, code: "SCREENING_FAILED", message: failedMessage(result.code) };
    }
    const status = await callDatabase<string>("complete_screening", { p_screening_id: screeningId, p_fields: result.fields, p_findings: result.findings, p_usage: usage });
    // The record decides. If it could not be made, or was already closed, there is no acceptance.
    return status === worst(Object.values(result.fields).map((field) => field.decision)) ? answer(intake, result.fields, result.findings) : { ok: false, code: "SCREENING_FAILED", message: failedMessage("timed_out") };
  } catch {
    log("error", "screening.failed", { screeningId, proposalId, code: "not_recorded", outcome: "failed" });
    // Close it, so that the next try need not wait for it to run out. This changes nothing if the answer was saved after all.
    await callDatabase("fail_screening", { p_screening_id: screeningId, p_error_code: "internal_error", p_usage: usage }, false).catch(() => {});
    return { ok: false, code: "SCREENING_FAILED", message: failedMessage("internal_error") };
  }
}

/**
 * What the rules found, and what only the model found. The same contradiction is not asked about twice. Nothing is left
 * out for being uncertain: a person decides.
 */
function merge(details: Details, found: SecondLook["contradictions"]): FoundContradiction[] {
  const rules = ruleContradictions(details);
  const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const overlap = (one: string, two: string) => words(one).includes(words(two)) || words(two).includes(words(one));
  const known = (item: SecondLook["contradictions"][number]) => rules.some(({ a, b }) => [[item.a, item.b], [item.b, item.a]].some(([first, second]) =>
    first!.field === a.field && second!.field === b.field && overlap(first!.text, a.text) && overlap(second!.text, b.text)));
  const named = found.filter((item) => !known(item)).map(({ kind, a, b }) => nameContradiction(details, { kind, a, b }, "claude"));
  return [...new Map([...rules, ...named].map((item) => [item.id, item])).values()];
}

async function readAnswer(id: string): Promise<{ status: string; fields: FieldScreenings | null; findings: Findings | null } | null> {
  const { data } = await createAdminClient().from("input_screenings").select("status, fields, findings").eq("id", id).abortSignal(AbortSignal.timeout(12_000)).maybeSingle();
  return data;
}

/** Waits for a check that another request began, and gives the same answer. If that check fails, so does this. */
async function joinCheck(screeningId: string, details: Details, timeoutMs: number): Promise<ScreeningReply> {
  const end = performance.now() + timeoutMs + 5_000;
  while (performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const data = await readAnswer(screeningId);
    if (!data || data.status === "running") continue;
    return data.fields ? answer(details, data.fields, data.findings) : { ok: false, code: "SCREENING_FAILED", message: failedMessage("timed_out") };
  }
  return { ok: false, code: "SCREENING_ACTIVE", message: "These details are still being checked. Nothing was generated or submitted. Wait a minute, then try again." };
}

type Claude = Omit<ClaudeSettings, "model">;
const named = (asked: Asked) => Object.keys(asked) as NarrativeField[];
/** Do the details mean something? */
export async function askAboutDetails(claude: Claude, asked: Asked, content: string, timeoutMs: number) {
  const result = await askOnce(claude, screeningSystem, content, screeningSchema(named(asked)), (written) => readScreening(written, asked), timeoutMs);
  return result.ok ? { ...result, fields: result.value } : result;
}
/** Is anything in them aimed at the checker, and do two fields contradict each other? */
export const lookAgain = (claude: Claude, asked: Asked, content: string, timeoutMs: number) =>
  askOnce(claude, secondLookSystem, content, secondLookSchema(named(asked)), (written) => readSecondLook(written, asked), timeoutMs);

/** One call, never repeated here: the person decides whether to try again. */
async function askOnce<T>(claude: Claude, system: string, content: string, schema: Record<string, unknown>, read: (written: string) => T | null, timeoutMs: number): Promise<Result<T>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const call = claudeClient(claude, timeoutMs).messages.create({
      model: SCREENING_MODEL, max_tokens: SCREENING_MAX_TOKENS, system, messages: [{ role: "user", content }],
      output_config: { effort: "low", format: { type: "json_schema", schema } },
    }, { signal: stop.signal });
    const { data: reply, request_id } = await call.withResponse();
    const { input_tokens: inputTokens, output_tokens: outputTokens, cache_creation_input_tokens, cache_read_input_tokens } = reply.usage;
    const priced = reply.model === SCREENING_MODEL && !cache_creation_input_tokens && !cache_read_input_tokens;
    const known = { ...(request_id && { requestId: request_id }), ...(priced && { used: { inputTokens, outputTokens, costMicros: screeningCost(inputTokens, outputTokens) } }) };
    const failed = (code: FailureCode): Result<T> => ({ ok: false, code, ...known });
    if (reply.model !== SCREENING_MODEL) return failed("unexpected_model");
    if (reply.stop_reason === "refusal") return failed("refused");
    if (reply.stop_reason === "max_tokens") return failed("cut_off");
    if (reply.stop_reason !== "end_turn") return failed("incomplete_reply");
    const value = read(reply.content.flatMap((block) => (block.type === "text" ? block.text : [])).join(""));
    return value ? { ok: true, value, ...known } : failed("wrong_structure");
  } catch (error) {
    if (stop.signal.aborted) return { ok: false, code: "timed_out" };
    const failure = classifyError(error, false);
    return { ok: false, code: failure.code, ...(failure.requestId && { requestId: failure.requestId }), ...(failure.unused && { used: { inputTokens: 0, outputTokens: 0, costMicros: 0 } }) };
  } finally {
    clearTimeout(timer);
  }
}

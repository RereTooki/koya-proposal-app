import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "@/lib/auth";
import { claudeEnv, ConfigurationError } from "@/lib/env";
import { AppError, messageOf } from "@/lib/errors";
import { readStoredIntake } from "@/lib/intake/stored";
import { labels, missingItems } from "@/lib/intake/validate";
import { claudeFlags, contradictionFlags, fieldName, openFieldConflicts, ruleContradictions, settleDetails, type FoundContradiction } from "@/lib/checks/details";
import { readFileSet } from "@/lib/checks/files";
import { savedProblems } from "@/lib/checks/readiness";
import type { CheckFile } from "@/lib/checks/conflicts";
import { callClaude, type CallResult, type ClaudeSettings } from "./claude";
import { checkCommitments, type Flag } from "./commitments";
import { failureMessages, messageFor, type FailureCode } from "./failures";
import { CLAUDE_BUDGET_SECONDS, MAX_OUTPUT_TOKENS } from "./limits";
import { costMicros, type ModelId } from "./models";
import { buildSystemPrompt, buildUserMessage } from "./prompt";
import { recheckFlags } from "./recheck";
import { beginAttempt, completeRun, failRun, readRun, startRun, type Run, type RunUsage } from "./runs";
import { checkEvidence, type Document, type Source } from "./sources";
import { buildTerms, claudeParts, writeAppParts, type ClaudePart, type ClaudeText, type Sections, type Term } from "./sections";
import { partsOf, type WrittenSection } from "./visible";
import { log } from "@/lib/log";
import type { Advice } from "@/lib/screening/advice";
import { screenDetails } from "@/lib/screening/screen";
import { findInstructions, instructionField, instructionMessage, type Instruction } from "@/lib/manipulation/detect";

export type GenerateRequest = { proposalId: string; requestKey: string; expectedVersion: number; replaceEdited: boolean;
  /** One section to write again. Null for the whole proposal. */
  section?: WrittenSection | null;
};
export type GenerateReply =
  | { ok: true; run: Run; gaps: string[] }
  /** A run is present when one was made. Without it, nothing was started and Claude was not called. */
  | { ok: false; code: string; message: string; run?: Run; /** What to put right, when the details were checked and not accepted. */ advice?: Advice[];
    /** Words aimed at the checker, and contradictions between two fields. Each is a decision of its own. */ instructions?: Instruction[]; contradictions?: Flag[] };

/** Tests replace these with a pretend Claude server and shorter times. */
export type Options = { claude?: ClaudeSettings; budgetMs?: number; retryWaitMs?: number; neededToRetryMs?: number; screeningMs?: number };

const newerVersion = "A newer version of this proposal was saved, so nothing was generated. Reload the page.";
const refuse = (code: string, message: string): GenerateReply & { ok: false } => ({ ok: false, code, message });

/** What is needed to call Claude. Throws a ConfigurationError when it is not set up. */
export function claudeSettings(): ClaudeSettings {
  const env = claudeEnv();
  return { apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL, baseURL: process.env.ANTHROPIC_BASE_URL };
}

type Prompt = { system: string; user: string; parts: readonly ClaudePart[]; documents: (Document & { hash: string })[] };

/** The most one call can cost. Text never has more tokens than bytes; 2,000 more covers what the API adds. */
const largestCost = (model: ModelId, prompt: Prompt) => costMicros(model, Buffer.byteLength(prompt.system + prompt.user) + 2_000, MAX_OUTPUT_TOKENS);

/**
 * Writes a whole proposal, or one section of it. The run is saved in the database before Claude is called, and the
 * request waits for the result. Nothing continues in the background after it returns.
 */
export async function generateProposal(reader: SupabaseClient, user: CurrentUser, request: GenerateRequest, options: Options = {}): Promise<GenerateReply> {
  let claude: ClaudeSettings;
  try {
    claude = options.claude ?? claudeSettings();
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    log("error", "generation.not_configured", { code: "not_configured", missing: error.variables });
    return refuse("not_configured", failureMessages.not_configured);
  }

  const { proposalId, requestKey, expectedVersion, replaceEdited, section = null } = request;
  const base = await reader.from("proposal_versions").select("intake, sections, commercial_terms, flags")
    .eq("proposal_id", proposalId).eq("version_number", expectedVersion).maybeSingle();
  const proposal = await reader.from("proposals").select("owner_id, current_version").eq("id", proposalId).maybeSingle();
  if (base.error || proposal.error) return refuse("unavailable", "The service is unavailable, so nothing was started. Try again shortly.");
  if (proposal.data?.owner_id !== user.id) return refuse("NOT_FOUND", messageOf("NOT_FOUND"));
  // Nothing is ever written from details that could not be read and checked.
  if (!base.data) return refuse("VERSION_CONFLICT", newerVersion);
  const intake = readStoredIntake(base.data.intake);
  // Before a run, a reserved cost or a call to Claude: is there enough to write from? For the whole proposal and for one
  // section. An older version is left to the database, which starts nothing from it but can report a repeated request.
  const problems = proposal.data.current_version === expectedVersion ? savedProblems(intake) : [];
  if (problems.length > 0) {
    return refuse("DETAILS_NEEDED", `Nothing was generated. ${problems.map(({ field, message }) => `${labels[field]}: ${message}`).join(" ")}`);
  }
  const current = proposal.data.current_version === expectedVersion;
  // Is anything aimed at the checker or the writer, rather than describing the client's work? Free, and a decision of its
  // own: the requirement beside it is not rejected.
  const aimed = current ? findInstructions(intake) : [];
  if (aimed.length > 0) {
    return { ...refuse("INSTRUCTIONS_FOUND", `Nothing was generated. ${aimed.map((item) => `${instructionField(item.field)}: ${instructionMessage(item)}`).join(" ")}`), instructions: aimed };
  }
  // Do two fields contradict each other? Claude would have to choose one, so a person settles it first.
  const settled = (found: FoundContradiction[]) => openFieldConflicts(settleDetails({ intake, files: [], earlier: base.data!.flags ?? [], reported: contradictionFlags(intake, found) }));
  const contradicted = (open: Flag[]): GenerateReply => ({ ...refuse("DETAILS_CONTRADICT", `Nothing was generated. ${open.map(({ text, detail }) => `${fieldName(detail!.field)} and ${fieldName(detail!.other!.field)}: ${text} “${detail!.form_value}” “${detail!.other!.value}”`).join(" ")} Correct one of them, or explain on this page why both are right.`), contradictions: open });
  const known = current ? settled(ruleContradictions(intake)) : [];
  if (known.length > 0) return contradicted(known);
  // Do the details mean something? A separate, cheap check whose answer is kept for these exact words. Anything but an
  // acceptance ends here, before the cost of writing is reserved. The database asks for the same acceptance.
  const screened = await screenDetails(user, proposalId, expectedVersion, intake, claude, options.screeningMs);
  if (!screened.ok) {
    if (screened.code === "VERSION_CONFLICT") return refuse(screened.code, newerVersion);
    return { ...refuse(screened.code, screened.advice || screened.instructions ? `Nothing was generated. ${screened.message}` : screened.message), ...(screened.advice && { advice: screened.advice }), ...(screened.instructions && { instructions: screened.instructions }) };
  }
  const noticed = current ? settled(screened.contradictions) : [];
  if (noticed.length > 0) return contradicted(noticed);
  const parts = section ? partsOf(section) : claudeParts;
  // Only files that were read, and are still in use. Row-level security limits them to the owner's.
  const found = await readFileSet(reader, proposalId);
  if (!found) return refuse("unavailable", "The supporting files could not be read, so nothing was started. Try again shortly.");
  // A file read before unusable text was refused may still be marked as read. It is left out.
  const documents = found.files;
  const prompt: Prompt = { system: buildSystemPrompt(parts, documents.length > 0), user: buildUserMessage(intake, parts, documents), parts, documents };

  // The database checks the owner, the version, the details, the limits and other active runs.
  let runId: string;
  try {
    const started = await startRun({ userId: user.id, proposalId, requestKey, expectedVersion, replaceEdited, section, model: claude.model, reserveMicros: largestCost(claude.model, prompt) });
    runId = started.run_id;
    if (started.outcome === "existing") return await reply(reader, runId, intake);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (error.code !== "UNEXPECTED") {
      return refuse(error.code, error.code === "VERSION_CONFLICT" ? newerVersion : error.message);
    }
    log("error", "generation.failed", { proposalId, code: "start_not_confirmed", outcome: "failed" });
    return refuse("unavailable", "We could not confirm that generation started. Reload the page to see.");
  }

  const usage: RunUsage = { measuredAttempts: 0, elapsedMs: 0 };
  log("info", "generation.started", { runId, proposalId, version: expectedVersion, section: section ?? "all", model: claude.model });
  try {
    const result = await callWithOneRetry(runId, claude, prompt, usage, options);
    // Null means the run was already closed, because it expired or the proposal was edited.
    if (result?.ok) {
      const sources = result.evidence ? checkEvidence(result.evidence, prompt.documents) : [];
      const reported = result.evidence ? claudeFlags(result.evidence, prompt.documents, intake) : [];
      await save(runId, result.text, sources, section, intake, base.data as Base, usage, documents, reported, contradictionFlags(intake, screened.contradictions));
    }
    else if (result) await failRun(runId, result.code, usage);
    logEnd(runId, proposalId, result, usage);
    return await reply(reader, runId, intake);
  } catch {
    log("error", "generation.failed", { runId, proposalId, code: "not_recorded", outcome: "failed" });
    // Only an unfinished run is changed by this. If the text was in fact saved, that stands.
    await failRun(runId, "internal_error", usage).catch(() => undefined);
    return await reply(reader, runId, intake).catch(() => refuse("unavailable", "We could not confirm the result. Reload the page to see it."));
  }
}

function logEnd(runId: string, proposalId: string, result: CallResult | null, usage: RunUsage) {
  const ok = result?.ok === true;
  log(ok ? "info" : "warn", ok ? "generation.completed" : "generation.failed", {
    runId, proposalId, outcome: ok ? "ok" : "failed", ...(!ok && { code: result ? result.code : "run_already_closed" }),
    durationMs: usage.elapsedMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costMicros: usage.costMicros,
  });
}

async function callWithOneRetry(runId: string, claude: ClaudeSettings, prompt: Prompt, usage: RunUsage, options: Options): Promise<CallResult | null> {
  const { budgetMs = CLAUDE_BUDGET_SECONDS * 1000, retryWaitMs = 2_000, neededToRetryMs = 60_000 } = options;
  const startedAt = performance.now();
  const remaining = () => budgetMs - (performance.now() - startedAt);

  for (let attempt = 1; ; attempt++) {
    if ((await beginAttempt(runId, usage)) !== "running") return null;
    const result = await callClaude(claude, prompt.system, prompt.user, prompt.parts, remaining(), prompt.documents.length > 0);
    record(usage, result, performance.now() - startedAt);
    if (result.ok) return result;
    log("warn", "generation.attempt_failed", { runId, attempt, code: result.code, requestRef: result.requestId ?? null });

    const wait = result.waitSeconds === undefined ? retryWaitMs : result.waitSeconds * 1000;
    if (attempt === 2 || !result.retry || remaining() - wait < neededToRetryMs) return result;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

function record(usage: RunUsage, result: CallResult, elapsedMs: number) {
  usage.elapsedMs = Math.round(elapsedMs);
  usage.requestId = result.requestId ?? usage.requestId;
  // A request that was turned away used nothing. Anything else without figures stays unknown.
  const used = result.usage ?? (!result.ok && result.unused ? { inputTokens: 0, outputTokens: 0, costMicros: 0 } : null);
  if (!used) return;
  usage.measuredAttempts += 1;
  usage.inputTokens = (usage.inputTokens ?? 0) + used.inputTokens;
  usage.outputTokens = (usage.outputTokens ?? 0) + used.outputTokens;
  usage.costMicros = (usage.costMicros ?? 0) + used.costMicros;
}

type Base = { sections: Record<string, string>; commercial_terms: Term[]; flags: Flag[] };

async function save(runId: string, text: Partial<ClaudeText>, sources: Source[], section: WrittenSection | null, intake: ReturnType<typeof readStoredIntake>, base: Base, usage: RunUsage, files: CheckFile[], reported: Flag[], contradictions: Flag[]) {
  if (section) {
    // Only the new words are sent. The database adds them to the saved version, and keeps its terms.
    const flags = recheckFlags({ ...base, intake }, { sections: { ...base.sections, ...text }, intake });
    // It also keeps every check on the details, settled or not. Anything newly reported is added.
    await completeRun(runId, text, base.commercial_terms, [...flags, ...reported], usage, sources);
    return;
  }
  const sections = { ...text, ...writeAppParts(intake) } as Sections;
  const details = settleDetails({ intake, files, earlier: base.flags ?? [], reported: [...contradictions, ...reported], wholeProposal: true });
  await completeRun(runId, sections, buildTerms(intake, base.commercial_terms), [...checkCommitments(sections, intake), ...details], usage, sources);
}

/** Says what the database holds, never what this request hoped for. */
async function reply(reader: SupabaseClient, runId: string, intake: ReturnType<typeof readStoredIntake>): Promise<GenerateReply> {
  const run = await readRun(reader, runId);
  if (!run) return refuse("unavailable", "We could not confirm the result. Reload the page to see it.");
  if (run.status === "running" || run.status === "succeeded") {
    return { ok: true, run, gaps: missingItems(intake, "submit").map((item) => (item === "price" ? labels.price_type : labels[item])) };
  }
  return { ok: false, code: run.status, message: run.message ?? messageFor("internal_error" satisfies FailureCode), run };
}

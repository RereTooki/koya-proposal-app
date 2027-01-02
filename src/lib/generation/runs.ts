import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toAppError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Usage } from "./claude";
import { messageFor } from "./failures";
import type { Flag } from "./commitments";
import type { Sections, Term } from "./sections";
import type { Source } from "./sources";
import type { WrittenSection } from "./visible";

export type RunStatus = "running" | "succeeded" | "failed" | "expired" | "discarded";
export type Run = { id: string; status: RunStatus; section: WrittenSection | null; baseVersion: number; resultVersion: number | null; startedAt: string; expiresAt: string; message: string | null };

/** What the calls so far used. Cost is null while no call has reported it. */
export type RunUsage = Partial<Usage> & { measuredAttempts: number; elapsedMs: number; requestId?: string };

const toRow = (usage: RunUsage) => ({
  measured_attempts: usage.measuredAttempts, elapsed_ms: usage.elapsedMs, provider_request_id: usage.requestId ?? null,
  input_tokens: usage.inputTokens ?? null, output_tokens: usage.outputTokens ?? null, cost_micros: usage.costMicros ?? null,
});

const timeLimit = () => AbortSignal.timeout(12_000);
const DEADLOCK = "40P01";

/**
 * Runs a database function. A lost reply is asked for once more: each function is safe to repeat. So is one that the
 * database undid because it and another request were each waiting for the other.
 */
export async function callDatabase<T>(name: string, args: Record<string, unknown>, repeat = true): Promise<T> {
  const { data, error } = await createAdminClient().rpc(name, args).abortSignal(timeLimit());
  if (!error) return data as T;
  if (repeat && (!error.code || error.code === DEADLOCK)) return callDatabase(name, args, false);
  throw toAppError(error);
}

export async function startRun(input: { userId: string; proposalId: string; requestKey: string; expectedVersion: number; replaceEdited: boolean; section: WrittenSection | null; model: string; reserveMicros: number }) {
  const [row] = await callDatabase<{ run_id: string; outcome: "started" | "existing" }[]>("start_generation", {
    p_actor_id: input.userId, p_proposal_id: input.proposalId, p_request_key: input.requestKey, p_expected_version: input.expectedVersion,
    p_model: input.model, p_reserve_micros: input.reserveMicros, p_replace_edited: input.replaceEdited, p_target_section: input.section,
    // Not repeated: after a lost reply, "existing" could no longer be told apart from another request's run.
  }, false);
  return row!;
}

// Not repeated either: a repeat would count a second attempt.
export const beginAttempt = (runId: string, usage: RunUsage) =>
  callDatabase<RunStatus>("begin_generation_attempt", { p_run_id: runId, p_usage: toRow(usage) }, false);

export async function completeRun(runId: string, sections: Partial<Sections>, terms: Term[], flags: Flag[], usage: RunUsage, sources: Source[] = []) {
  const [row] = await callDatabase<{ outcome: RunStatus; version_number: number | null }[]>("complete_generation", {
    p_run_id: runId, p_sections: sections, p_terms: terms, p_flags: flags, p_usage: toRow(usage), p_sources: sources,
  });
  return row!;
}

export const failRun = (runId: string, code: string, usage: RunUsage) =>
  callDatabase<RunStatus>("fail_generation", { p_run_id: runId, p_error_code: code, p_usage: toRow(usage) });

const expiredMessage = "Text generation was interrupted, so nothing was changed. Try again.";

type Row = { id: string; status: RunStatus; target_section: WrittenSection | null; base_version: number; created_at: string; expires_at: string; error_code: string | null; result: { version_number: number } | null };
const columns = "id, status, target_section, base_version, created_at, expires_at, error_code, result:proposal_versions(version_number)";

const toRun = (row: Row): Run => ({
  id: row.id, status: row.status, section: row.target_section, baseVersion: row.base_version, resultVersion: row.result?.version_number ?? null,
  startedAt: row.created_at, expiresAt: row.expires_at,
  message: row.status === "expired" ? expiredMessage : row.status === "failed" || row.status === "discarded" ? messageFor(row.error_code) : null,
});

/** Reads as the signed-in person, so row-level security decides what they may see. */
export async function readRun(reader: SupabaseClient, runId: string): Promise<Run | null> {
  const { data, error } = await reader.from("generation_runs").select(columns).eq("id", runId).abortSignal(timeLimit()).maybeSingle();
  if (error) throw new Error("Could not load the generation run");
  return data && toRun(data as unknown as Row);
}

/** The latest run for a proposal. One that was interrupted is closed first. */
export async function readLatestRun(reader: SupabaseClient, userId: string, proposalId: string): Promise<Run | null> {
  await callDatabase("expire_generation", { p_actor_id: userId, p_proposal_id: proposalId });
  const { data, error } = await reader.from("generation_runs").select(columns)
    .eq("proposal_id", proposalId).order("created_at", { ascending: false }).limit(1).abortSignal(timeLimit()).maybeSingle();
  if (error) throw new Error("Could not load the generation run");
  return data && toRun(data as unknown as Row);
}

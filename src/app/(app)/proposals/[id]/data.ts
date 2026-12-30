import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { readStoredIntake } from "@/lib/intake/stored";
import { createUserClient } from "@/lib/supabase/server";

export type HistoryItem = { id: number; action: string; details: Record<string, unknown>; created_at: string; actor_id: string | null };

/** A badly formed address gets the same answer as a proposal that is missing or not yours. */
export function readProposalId(id: string): string {
  const parsed = z.uuid().safeParse(id);
  return parsed.success ? parsed.data : notFound();
}

/** The latest version of the signed-in person's own proposal. Row-level security returns nothing for anyone else's. */
export async function getOwnProposal(id: string) {
  const supabase = await createUserClient();
  const proposal = await supabase.from("proposals").select("id, status, current_version, updated_at").eq("id", id).maybeSingle();
  if (proposal.error) throw new Error("Could not load the proposal");
  if (!proposal.data) return null;
  const version = await supabase.from("proposal_versions").select("intake, sections")
    .eq("proposal_id", id).eq("version_number", proposal.data.current_version).single();
  if (version.error) throw new Error("Could not load the proposal version");
  return { ...proposal.data, intake: readStoredIntake(version.data.intake), hasText: Object.keys(version.data.sections).length > 0 };
}

/** What an approver may see: submitted versions only, newest first (see finding F6). */
export async function getSubmissions(id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("approval_queue").select("request_id, version_id, version_number, status, submitted_at")
    .eq("proposal_id", id).order("version_number", { ascending: false });
  if (error) throw new Error("Could not load submissions");
  return data;
}

export async function getSubmittedIntake(versionId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("proposal_versions").select("intake").eq("id", versionId).single();
  if (error) throw new Error("Could not load the submitted version");
  return readStoredIntake(data.intake);
}

/** The newest actions. Row-level security limits an approver to actions on submitted versions. */
export async function getHistory(id: string): Promise<(HistoryItem & { actor: string })[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("audit_events").select("id, action, details, created_at, actor_id")
    .eq("proposal_id", id).order("id", { ascending: false }).limit(50);
  if (error) throw new Error("Could not load the history");
  const people = await supabase.from("profiles").select("id, full_name").in("id", [...new Set(data.flatMap((item) => item.actor_id ?? []))]);
  if (people.error) throw new Error("Could not load names");
  const names = new Map(people.data.map((person) => [person.id, person.full_name as string]));
  return data.map((item) => ({ ...item, actor: names.get(item.actor_id) ?? "Unknown user" }));
}

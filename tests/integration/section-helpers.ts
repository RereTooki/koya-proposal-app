import { createHash } from "node:crypto";
import { expect } from "vitest";
import { checkCommitments } from "@/lib/generation/commitments";
import { buildTerms, writeAppParts } from "@/lib/generation/sections";
import { readStoredIntake } from "@/lib/intake/stored";
import { goodText } from "../claude-stub";
import { draft, generate, owner, versions, type Made } from "./generation-helpers";
import { admin, type TestUser } from "./helpers";

export const price = { currency: "NGN", min_minor: 500000000, max_minor: 500000000 };
export const complete = { proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", ...price, note: "INTERNAL-NOTE" } };
export const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
export const hashes = (sections: Record<string, string>) => Object.fromEntries(Object.entries(sections).map(([part, text]) => [part, hash(text)]));
export const without = (all: Record<string, string>, ...parts: string[]) => Object.fromEntries(Object.entries(all).filter(([part]) => !parts.includes(part)));

export async function written(behaviour = "good", sectionBehaviour = "good", user = owner): Promise<Made> {
  const made = await draft(behaviour, user, { ...complete, client_needs_summary: `Orders are missed because staff copy them by hand. [[stub:${behaviour}]] [[section:${sectionBehaviour}]]` });
  const result = await generate(made);
  expect(result.ok).toBe(true);
  return made;
}

/** The same content saved directly, for tests that do not need a generation. Those are limited to ten an hour. */
export async function saved(text: Partial<typeof goodText> = {}): Promise<Made> {
  const made = await draft("good", owner, complete);
  const intake = (await versions(made.id))[0]!.intake;
  const details = readStoredIntake(intake);
  const sections = { ...goodText, ...text, ...writeAppParts(details) };
  const { error } = await admin.rpc("save_version", { ...target(made, 1), p_change_kind: "generation", p_intake: intake, p_sections: sections, p_terms: buildTerms(details, []), p_sources: [], p_flags: checkCommitments(sections, details) });
  if (error) throw error;
  return made;
}
export const target = (made: Made, version: number, actor: TestUser = made.user) => ({ p_actor_id: actor.id, p_proposal_id: made.id, p_expected_version: version });
export const edit = (made: Made, version: number, changes: object, flags: unknown[] = [], actor?: TestUser) => admin.rpc("edit_sections", { ...target(made, version, actor), p_changes: changes, p_flags: flags });
export const confirm = (made: Made, version: number, id: string, value: object, confirmed = true, actor?: TestUser) =>
  admin.rpc("set_term_confirmed", { ...target(made, version, actor), p_term_id: id, p_value: value, p_confirmed: confirmed, p_flags: [] });
export const dismiss = (made: Made, version: number, flag: string, reason: string | null, actor?: TestUser) => admin.rpc("dismiss_flag", { ...target(made, version, actor), p_flag_id: flag, p_reason: reason });
export const latest = async (made: Made) => (await versions(made.id)).at(-1)!;

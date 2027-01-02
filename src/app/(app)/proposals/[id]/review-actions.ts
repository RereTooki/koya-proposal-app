"use server";

import { z } from "zod";
import type { CurrentUser } from "@/lib/auth";
import { contradictionFlags, isDetail, settleDetails } from "@/lib/checks/details";
import { readFileSet } from "@/lib/checks/files";
import type { Flag } from "@/lib/generation/commitments";
import { recheckFlags } from "@/lib/generation/recheck";
import { readParts } from "@/lib/generation/schema";
import { buildTerms, writeAppParts, type Term } from "@/lib/generation/sections";
import { appSections, partName, partsOf, sectionTitle, writtenSections } from "@/lib/generation/visible";
import { currencies } from "@/lib/intake/money";
import { reasonProblem } from "@/lib/intake/reasons";
import { readStoredIntake } from "@/lib/intake/stored";
import { cleanText } from "@/lib/intake/validate";
import { looksLikeJunk } from "@/lib/intake/words";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/server";
import { databaseFailure, failure, signedInUser, timeLimit, type SaveFailure } from "../action-helpers";
import { note, operation } from "@/lib/log";
import { getScreening } from "./data";

/** The words someone else saved in this section, so the two can be compared. */
export type SectionConflict = { version: number; savedBy: string; savedAt: string; texts: Record<string, string> };
export type ReviewResult = { ok: true; href: string } | (Omit<SaveFailure, "conflict" | "errors"> & { conflict?: SectionConflict; needsConfirmation?: boolean });

const base = z.strictObject({
  // Only compared with the real session, to notice a change of account. It grants nothing.
  userId: z.uuid(), proposalId: z.uuid(), expectedVersion: z.number().int().positive().max(1_000_000),
});
const saveSchema = base.extend({ section: z.enum(writtenSections), texts: z.record(z.string(), z.string().max(50_000)) });
const rebuildSchema = base.extend({ section: z.enum(appSections), replaceEdited: z.boolean() });
const minor = z.number().int().positive().max(999_999_999_999_999);
const termSchema = base.extend({
  confirmed: z.boolean(),
  // The value on the person's screen. The database confirms it only if it is still the recorded one.
  term: z.discriminatedUnion("id", [
    z.strictObject({ id: z.literal("price"), value: z.strictObject({ currency: z.enum(currencies), min_minor: minor, max_minor: minor }) }),
    z.strictObject({ id: z.literal("timeline"), value: z.strictObject({ text: z.string().min(1).max(20_000) }) }),
  ]),
});
const dismissSchema = base.extend({ flagId: z.string().min(1).max(200), reason: z.string().max(5_000) });

type Saved = { intake: unknown; sections: Record<string, string>; commercial_terms: Term[]; flags: Flag[] };
type Request = z.infer<typeof base>;
const stale = "A newer version was saved after you opened this page, so nothing was changed. Reload the page to see it.";

/** Checks the account, then reads the version being changed as that person. */
async function open<T extends Request>(schema: z.ZodType<T>, input: unknown, kept = ""): Promise<{ user: CurrentUser; request: T; saved: Saved; intake: ReturnType<typeof readStoredIntake> } | SaveFailure> {
  const user = await signedInUser(kept);
  if ("ok" in user) return user;
  const parsed = schema.safeParse(input);
  if (!parsed.success) return failure("The request could not be read, so nothing was saved.");
  const request = parsed.data;
  note({ proposalId: request.proposalId, version: request.expectedVersion });
  if (request.userId !== user.id) {
    return failure(`You are now signed in as ${user.full_name}, but this page was opened by a different account. Nothing was saved.`);
  }
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("proposal_versions").select("intake, sections, commercial_terms, flags")
    .eq("proposal_id", request.proposalId).eq("version_number", request.expectedVersion).maybeSingle();
  if (error) return failure(`The service is unavailable, so nothing was saved. ${kept}Try again shortly.`);
  if (!data) return databaseFailure("open version", { code: "P0001", message: "NOT_FOUND" });
  return { user, request, saved: data as Saved, intake: readStoredIntake(data.intake) };
}

const target = ({ proposalId, expectedVersion }: Request, user: CurrentUser) => ({ p_actor_id: user.id, p_proposal_id: proposalId, p_expected_version: expectedVersion });

async function run(name: string, args: Record<string, unknown>, proposalId: string): Promise<ReviewResult> {
  const { data, error } = await createAdminClient().rpc(name, args).abortSignal(timeLimit());
  if (!error) return { ok: true, href: `/proposals/${proposalId}?saved=${data}` };
  if (error.message === "VERSION_CONFLICT") return failure(stale) as ReviewResult;
  const failed = databaseFailure(name, error) as ReviewResult;
  return error.message === "CONFIRM_REPLACE" ? { ...failed, needsConfirmation: true } as ReviewResult : failed;
}

/** Saves one section's words as a new version. Every other section is copied by the database. */
export async function saveSection(input: unknown): Promise<ReviewResult> {
  return operation("section.save", {}, () => saveSectionNow(input));
}

async function saveSectionNow(input: unknown): Promise<ReviewResult> {
  const kept = "Your text is still here. ";
  const opened = await open(saveSchema, input, kept);
  if ("ok" in opened) return opened as ReviewResult;
  const { user, request, saved, intake } = opened;
  const texts = readParts(request.texts, partsOf(request.section));
  if (!texts) return failure("Nothing was saved. Fill in every box, and keep each one within its limit.") as ReviewResult;

  const junk = Object.entries(texts).find(([, text]) => looksLikeJunk(text));
  if (junk) return failure(`Nothing was saved. ${partName(junk[0])} appears repetitive or incomplete. Review it, then save again.`) as ReviewResult;

  const flags = recheckFlags({ ...saved, intake }, { sections: { ...saved.sections, ...texts }, intake });
  const { data, error } = await createAdminClient()
    .rpc("edit_sections", { ...target(request, user), p_changes: texts, p_flags: flags }).abortSignal(timeLimit());
  if (!error) return { ok: true, href: `/proposals/${request.proposalId}?saved=${data}` };
  if (error.message !== "VERSION_CONFLICT") return databaseFailure("edit_sections", error) as ReviewResult;

  const supabase = await createUserClient();
  const latest = await supabase.from("proposal_versions").select("version_number, sections, author_id, created_at, author:profiles(full_name)")
    .eq("proposal_id", request.proposalId).order("version_number", { ascending: false }).limit(1).single();
  if (latest.error) return failure(`Someone saved a newer version, so nothing was saved. ${kept}Save again to compare the two.`) as ReviewResult;
  const { version_number, sections, author_id, created_at } = latest.data;
  const author = latest.data.author as unknown as { full_name: string } | null;
  return {
    ok: false, message: `A newer version was saved after you opened this one, so your changes were not saved. ${kept.trim()}`,
    conflict: {
      version: version_number, savedAt: created_at,
      texts: Object.fromEntries(partsOf(request.section).map((part) => [part, (sections as Record<string, string>)[part] ?? ""])),
      savedBy: author_id === user.id ? "you, in another tab or on another device" : author?.full_name ?? "someone else",
    },
  };
}

/** Writes Timeline or Pricing again from the call details. Claude is not involved. */
export async function rebuildSection(input: unknown): Promise<ReviewResult> {
  return operation("section.rebuild", {}, () => rebuildSectionNow(input));
}

async function rebuildSectionNow(input: unknown): Promise<ReviewResult> {
  const opened = await open(rebuildSchema, input);
  if ("ok" in opened) return opened as ReviewResult;
  const { user, request, saved, intake } = opened;
  const text = writeAppParts(intake)[request.section];
  const flags = recheckFlags({ ...saved, intake }, { sections: { ...saved.sections, [request.section]: text }, intake });
  const result = await run("rebuild_section", {
    ...target(request, user), p_section: request.section, p_text: text, p_terms: buildTerms(intake, saved.commercial_terms), p_flags: flags, p_replace_edited: request.replaceEdited,
  }, request.proposalId);
  if (!result.ok && result.message.startsWith("This is already saved")) return { ok: false, message: `${sectionTitle(request.section)} already matches the call details, so nothing was changed.` };
  return result;
}

/** Confirms the recorded price or timeline, or withdraws that. */
export async function setTermConfirmed(input: unknown): Promise<ReviewResult> {
  return operation("term.confirm", {}, () => setTermConfirmedNow(input));
}

async function setTermConfirmedNow(input: unknown): Promise<ReviewResult> {
  const opened = await open(termSchema, input);
  if ("ok" in opened) return opened as ReviewResult;
  const { user, request, saved, intake } = opened;
  const section = request.term.id === "price" ? "pricing" : "timeline";
  // Confirming a value while the text says something else would mislead the approver.
  if (request.confirmed && saved.sections[section] !== undefined && saved.sections[section] !== writeAppParts(intake)[section]) {
    return { ok: false, message: `The ${sectionTitle(section)} text does not match the call details. Rebuild that section first. Nothing was confirmed.` };
  }
  return run("set_term_confirmed", {
    ...target(request, user), p_term_id: request.term.id, p_value: request.term.value, p_confirmed: request.confirmed,
    p_flags: recheckFlags({ ...saved, intake }, { sections: saved.sections, intake }),
  }, request.proposalId);
}

/** Closes one blocking flag. The database refuses it without a written reason. */
export async function dismissFlag(input: unknown): Promise<ReviewResult> {
  return operation("flag.dismiss", {}, () => dismissFlagNow(input));
}

async function dismissFlagNow(input: unknown): Promise<ReviewResult> {
  const opened = await open(dismissSchema, input);
  if ("ok" in opened) return opened as ReviewResult;
  const { user, request, saved, intake } = opened;
  const reason = cleanText(request.reason);
  if (reason.includes("\0") || !reason.isWellFormed()) return { ok: false, message: "The reason contains a character that cannot be saved. Retype it." };
  if (reason.length > 1000) return { ok: false, message: "Keep the reason within 1,000 characters. Nothing was saved." };
  const problem = reasonProblem(reason, "explanation");
  if (problem) return { ok: false, message: `${problem} Nothing was saved.` };
  if (Object.keys(saved.sections ?? {}).length === 0) {
    // Before there is any text, the checks are not saved yet. They are worked out here, never taken from the browser.
    const flags = await currentChecks(request, saved, intake);
    if (!flags) return { ok: false, message: "The supporting files could not be read, so nothing was saved. Try again shortly." };
    return run("settle_contradiction", { ...target(request, user), p_flags: flags, p_flag_id: request.flagId, p_reason: reason }, request.proposalId);
  }
  return run("dismiss_flag", { ...target(request, user), p_flag_id: request.flagId, p_reason: reason }, request.proposalId);
}

/** Every check on the details as it stands now, keeping what was settled. Null when the files could not be read. */
async function currentChecks(request: Request, saved: Saved, intake: ReturnType<typeof readStoredIntake>): Promise<Flag[] | null> {
  const [found, screening] = await Promise.all([createUserClient().then((reader) => readFileSet(reader, request.proposalId)), getScreening(request.proposalId)]);
  return found && settleDetails({ intake, files: found.files, earlier: saved.flags ?? [], reported: contradictionFlags(intake, screening?.findings.contradictions ?? []) }).filter(isDetail);
}

/**
 * Compares the details with the files as they are now, and saves the result as a new version. Used
 * when files were added or removed after the text was written. It settles nothing by itself.
 */
export async function refreshChecks(input: unknown): Promise<ReviewResult> {
  return operation("checks.refresh", {}, () => refreshChecksNow(input));
}

async function refreshChecksNow(input: unknown): Promise<ReviewResult> {
  const opened = await open(base, input);
  if ("ok" in opened) return opened as ReviewResult;
  const { user, request, saved, intake } = opened;
  const flags = await currentChecks(request, saved, intake);
  if (!flags) return { ok: false, message: "The supporting files could not be read, so nothing was saved. Try again shortly." };
  return run("refresh_checks", { ...target(request, user), p_flags: flags }, request.proposalId);
}

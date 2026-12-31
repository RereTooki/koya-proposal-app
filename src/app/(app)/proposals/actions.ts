"use server";

import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { toAppError } from "@/lib/errors";
import { toFormValues, type Values } from "@/lib/intake/form-values";
import { readStoredIntake } from "@/lib/intake/stored";
import { afterDetailsEdit } from "@/lib/generation/after-edit";
import { validateIntake, type FieldMessages, type Intake } from "@/lib/intake/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/server";

/** The version that was saved while this one was being edited. */
export type Conflict = { version: number; savedBy: string; savedAt: string; values: Values };
export type SaveFailure = { ok: false; message: string; errors?: FieldMessages; needsSignIn?: boolean; conflict?: Conflict };
export type SaveResult = { ok: true; href: string } | SaveFailure;

// userId is only compared with the real session, to notice a change of account. It grants nothing.
const formSchema = z.object({ userId: z.uuid(), values: z.record(z.string(), z.unknown()) });
// The key stays the same for every attempt from one form, so a repeat finds the first proposal.
const createSchema = formSchema.extend({ submissionKey: z.uuid() });
const saveSchema = formSchema.extend({ proposalId: z.uuid(), expectedVersion: z.number().int().positive() });

const failure = (message: string, more: Partial<SaveFailure> = {}): SaveFailure => ({ ok: false, message, ...more });
const unreadable = failure("The form could not be read, so nothing was saved.");
const restoreSchema = z.object({
  userId: z.uuid(), proposalId: z.uuid(), sourceVersion: z.number().int().positive(), expectedVersion: z.number().int().positive(),
});

const unconfirmed = failure("We could not confirm that this was saved. Your text is still here. Save again: this will not save it twice.");
const timeLimit = () => AbortSignal.timeout(15_000);

/** Anyone can send these requests without using the form, so every one is checked from the start. */
async function signedInUser(kept = "Your text is still here. "): Promise<CurrentUser | SaveFailure> {
  try {
    const user = await getCurrentUser();
    return user ?? failure(`Your session has ended, so nothing was saved. ${kept}Sign in using a new tab, then try again.`, { needsSignIn: true });
  } catch {
    return failure(`The service is unavailable, so nothing was saved. ${kept}Try again shortly.`);
  }
}

/** Checks the account and the content. The name comes from the account; any name sent is ignored. */
function checkForm(user: CurrentUser, form: z.infer<typeof formSchema>): SaveFailure | { intake: Intake & { salesperson_name: string } } {
  if (form.userId !== user.id) {
    return failure(`You are now signed in as ${user.full_name}, but this form was opened by a different account. Nothing was saved. Sign in with the original account, then save again.`);
  }
  const result = validateIntake(form.values);
  if (!result.ok) return failure("Nothing was saved. Correct the fields below.", { errors: result.errors });
  return { intake: { ...result.intake, salesperson_name: user.full_name } };
}

function databaseFailure(action: string, error: Parameters<typeof toAppError>[0]): SaveFailure {
  const { code, message } = toAppError(error);
  if (code !== "UNEXPECTED") return failure(`${message} Nothing was saved.`);
  console.error(`${action} failed`, error.code || "no response");
  return unconfirmed;
}

export async function createProposal(input: unknown): Promise<SaveResult> {
  const user = await signedInUser();
  if ("ok" in user) return user;
  if (user.role !== "salesperson") return failure("Only salespeople can create proposals. Nothing was saved.");
  const request = createSchema.safeParse(input);
  if (!request.success) return unreadable;
  const checked = checkForm(user, request.data);
  if ("ok" in checked) return checked;

  const { data, error } = await createAdminClient()
    .rpc("create_proposal", { p_actor_id: user.id, p_submission_key: request.data.submissionKey, p_intake: checked.intake })
    .abortSignal(timeLimit());
  if (error?.message === "KEY_REUSED") {
    return failure("An earlier version of this form was already saved, and is on your dashboard. These newer changes are not saved. Copy them, then add them by editing that proposal.");
  }
  if (error) return databaseFailure("create_proposal", error);
  return { ok: true, href: `/dashboard?created=${data[0].proposal_id}` };
}

/** Saves an edit as a new version. The database refuses it if anything newer was saved first. */
export async function saveProposal(input: unknown): Promise<SaveResult> {
  const user = await signedInUser();
  if ("ok" in user) return user;
  const request = saveSchema.safeParse(input);
  if (!request.success) return unreadable;
  const checked = checkForm(user, request.data);
  if ("ok" in checked) return checked;
  const { proposalId, expectedVersion } = request.data;

  // Everything this form does not edit is carried over from the version being edited.
  const supabase = await createUserClient();
  const opened = await supabase.from("proposal_versions").select("intake, sections, commercial_terms, sources, flags")
    .eq("proposal_id", proposalId).eq("version_number", expectedVersion).maybeSingle();
  if (opened.error) return failure("The service is unavailable, so nothing was saved. Your text is still here. Try again shortly.");
  if (!opened.data) return databaseFailure("save_version", { code: "P0001", message: "NOT_FOUND" });

  // A price or timeline that this app wrote into the text follows the new details.
  const kept = afterDetailsEdit(opened.data, readStoredIntake(opened.data.intake), checked.intake);

  const { error } = await createAdminClient()
    .rpc("save_version", {
      p_actor_id: user.id, p_proposal_id: proposalId, p_expected_version: expectedVersion, p_change_kind: "intake",
      p_intake: checked.intake, p_sections: kept.sections,
      p_terms: kept.terms,
      p_sources: opened.data.sources, p_flags: kept.flags,
    })
    .abortSignal(timeLimit());
  if (!error) return { ok: true, href: `/proposals/${proposalId}?saved=${expectedVersion + 1}` };
  if (error.message !== "VERSION_CONFLICT") return databaseFailure("save_version", error);

  const latest = await supabase.from("proposal_versions").select("version_number, intake, author_id, created_at, author:profiles(full_name)")
    .eq("proposal_id", proposalId).order("version_number", { ascending: false }).limit(1).single();
  if (latest.error) return failure("Someone saved a newer version, so nothing was saved. Your text is still here. Save again to compare the two.");
  const { version_number, intake, author_id, created_at } = latest.data;
  // The reply to an earlier attempt was lost. The newer version is this very save.
  if (version_number === expectedVersion + 1 && author_id === user.id && isDeepStrictEqual(intake, checked.intake)) {
    return { ok: true, href: `/proposals/${proposalId}?saved=${version_number}` };
  }
  const author = latest.data.author as unknown as { full_name: string } | null;
  return failure("A newer version was saved after you opened this one, so your changes were not saved. They are still here.", {
    conflict: {
      version: version_number, savedAt: created_at, values: toFormValues(readStoredIntake(intake)),
      savedBy: author_id === user.id ? "you, in another tab or on another device" : author?.full_name ?? "someone else",
    },
  });
}

/**
 * Copies an earlier version forward as a new one. The database checks the owner and refuses the
 * request if anything newer was saved since the page was opened. A repeat finds the first result.
 */
export async function restoreVersion(input: unknown): Promise<SaveResult> {
  const user = await signedInUser("");
  if ("ok" in user) return user;
  const request = restoreSchema.safeParse(input);
  if (!request.success) return failure("The request could not be read, so nothing was restored.");
  const { userId, proposalId, sourceVersion, expectedVersion } = request.data;
  if (userId !== user.id) {
    return failure(`You are now signed in as ${user.full_name}, but this page was opened by a different account. Nothing was restored.`);
  }

  const { data, error } = await createAdminClient()
    .rpc("restore_version", { p_actor_id: user.id, p_proposal_id: proposalId, p_source_version: sourceVersion, p_expected_version: expectedVersion })
    .abortSignal(timeLimit());
  if (error?.message === "VERSION_CONFLICT") {
    return failure("A newer version was saved after you opened this page, so nothing was restored. Reload the page to see it.");
  }
  if (error) {
    const { code, message } = toAppError(error);
    if (code !== "UNEXPECTED") return failure(`${message} Nothing was restored.`);
    console.error("restore_version failed", error.code || "no response");
    return failure("We could not confirm that this was restored. Try again: it will not be restored twice.");
  }
  const { restored_version, outcome } = data[0] as { restored_version: number; outcome: string };
  if (outcome === "unchanged") return failure(`The current version already has the content of version ${sourceVersion}, so nothing was changed.`);
  return { ok: true, href: `/proposals/${proposalId}?saved=${restored_version}&from=${sourceVersion}` };
}

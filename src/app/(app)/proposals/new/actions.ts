"use server";

import { z } from "zod";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { toAppError } from "@/lib/errors";
import { validateIntake, type FieldMessages } from "@/lib/intake/validate";
import { createAdminClient } from "@/lib/supabase/admin";

export type CreateResult =
  | { ok: true; proposalId: string }
  | { ok: false; message: string; errors?: FieldMessages; needsSignIn?: boolean };

// The key stays the same for every attempt from one form, so a repeat finds the first proposal.
const requestSchema = z.object({ submissionKey: z.uuid(), values: z.record(z.string(), z.unknown()) });

/** Anyone can send this request without using the form, so nothing in it is trusted. */
export async function createProposal(input: unknown): Promise<CreateResult> {
  let user: CurrentUser | null;
  try {
    user = await getCurrentUser();
  } catch {
    return { ok: false, message: "The service is unavailable, so nothing was saved. Your text is still here. Try again shortly." };
  }
  if (!user) {
    return { ok: false, needsSignIn: true, message: "Your session has ended, so nothing was saved. Your text is still here. Sign in using a new tab, then save again." };
  }
  if (user.role !== "salesperson") return { ok: false, message: "Only salespeople can create proposals. Nothing was saved." };

  const request = requestSchema.safeParse(input);
  if (!request.success) return { ok: false, message: "The form could not be read, so nothing was saved." };
  const result = validateIntake(request.data.values);
  if (!result.ok) return { ok: false, message: "Nothing was saved. Correct the fields below.", errors: result.errors };

  const { data, error } = await createAdminClient()
    .rpc("create_proposal", {
      p_actor_id: user.id,
      p_submission_key: request.data.submissionKey,
      // The name comes from the account. Any name sent with the form is ignored.
      p_intake: { ...result.intake, salesperson_name: user.full_name },
    })
    .abortSignal(AbortSignal.timeout(15_000));

  if (error) {
    const { code, message } = toAppError(error);
    if (code === "KEY_REUSED") {
      return { ok: false, message: "An earlier version of this form was already saved, and is on your dashboard. These newer changes are not saved. Copy them before you leave this page." };
    }
    if (code !== "UNEXPECTED") return { ok: false, message };
    console.error("create_proposal failed", error.code || "no response");
    return { ok: false, message: "We could not confirm that this was saved. Your text is still here. Save again: this will not create a second proposal." };
  }
  return { ok: true, proposalId: data[0].proposal_id };
}

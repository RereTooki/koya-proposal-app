import "server-only";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { toAppError } from "@/lib/errors";
import type { Values } from "@/lib/intake/form-values";
import type { FieldMessages } from "@/lib/intake/validate";
import { log, note } from "@/lib/log";

/** The version that was saved while this one was being edited. */
export type Conflict = { version: number; savedBy: string; savedAt: string; values: Values };
export type SaveFailure = { ok: false; message: string; errors?: FieldMessages; needsSignIn?: boolean; conflict?: Conflict };
export type SaveResult = { ok: true; href: string } | SaveFailure;

export const failure = (message: string, more: Partial<SaveFailure> = {}): SaveFailure => ({ ok: false, message, ...more });
export const unconfirmed = failure("We could not confirm that this was saved. Your text is still here. Save again: this will not save it twice.");
export const timeLimit = () => AbortSignal.timeout(15_000);

/** Anyone can send these requests without using the form, so every one is checked from the start. */
export async function signedInUser(kept = "Your text is still here. "): Promise<CurrentUser | SaveFailure> {
  try {
    const user = await getCurrentUser();
    return user ?? failure(`Your session has ended, so nothing was saved. ${kept}Sign in using a new tab, then try again.`, { needsSignIn: true });
  } catch {
    return failure(`The service is unavailable, so nothing was saved. ${kept}Try again shortly.`);
  }
}

export function databaseFailure(action: string, error: Parameters<typeof toAppError>[0]): SaveFailure {
  const { code, message } = toAppError(error);
  note({ code });
  if (code !== "UNEXPECTED") return failure(`${message} Nothing was saved.`);
  log("error", "database.failed", { action, code: error.code || "no_response" });
  return unconfirmed;
}

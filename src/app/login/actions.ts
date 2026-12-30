"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { createUserClient } from "@/lib/supabase/server";

const credentials = z.object({ email: z.email(), password: z.string().min(1) });

export type LoginState = { error?: string; email?: string };

export async function login(_previous: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim();
  const parsed = credentials.safeParse({ email, password: form.get("password") });
  if (!parsed.success) return { email, error: "Enter a valid email address and your password." };

  const supabase = await createUserClient({ writeCookies: true });
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.status === 429) return { email, error: "Too many attempts. Wait a few minutes, then try again." };
    if (error.name === "AuthRetryableFetchError" || (error.status ?? 0) >= 500) {
      return { email, error: "The sign-in service is unavailable. Try again shortly." };
    }
    // The same message for every other cause, so it does not reveal which accounts exist.
    return { email, error: "The email address or password is incorrect." };
  }
  redirect(safeRedirectPath(form.get("next")));
}

export async function logout() {
  const supabase = await createUserClient({ writeCookies: true });
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

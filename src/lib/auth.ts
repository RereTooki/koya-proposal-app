import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createUserClient } from "@/lib/supabase/server";

const profileSchema = z.object({
  id: z.uuid(),
  full_name: z.string(),
  role: z.enum(["salesperson", "approver"]),
});

export type CurrentUser = z.infer<typeof profileSchema>;

/**
 * Returns the signed-in user, checked with Supabase rather than trusted from the cookie.
 * Every page, action and route must call this or requireUser. src/proxy.ts is only a convenience.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    // An outage must not look like being signed out.
    if (error && error.name === "AuthRetryableFetchError") throw new Error("Sign-in service unavailable");
    return null;
  }
  const profile = await supabase.from("profiles").select("id, full_name, role").eq("id", data.user.id).single();
  if (profile.error) throw new Error("Could not load your profile");
  return profileSchema.parse(profile.data);
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";

/**
 * Acts as the signed-in user, so row-level security applies to everything it does.
 *
 * Only signing in and out may write cookies. src/proxy.ts refreshes the session before every
 * page and action. Changing a cookie inside an action also makes Next.js reload the page,
 * which would discard a form being saved when the session has expired.
 */
export async function createUserClient({ writeCookies = false } = {}) {
  // Read cookies first: this marks the page as per-request, so it is never pre-built.
  const cookieStore = await cookies();
  const env = publicEnv();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(items) {
        if (!writeCookies) return;
        for (const { name, value, options } of items) cookieStore.set(name, value, options);
      },
    },
  });
}

import { createBrowserClient } from "@supabase/ssr";

/** Signed in as the person, with the publishable key. Used only to upload a file the database has reserved. */
export function createUploadClient() {
  // Read directly: the shared settings file names the server's settings, which do not belong in browser code.
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
}

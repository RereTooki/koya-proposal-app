import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const required = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_DB_URL"];
const missing = required.filter((name) => !process.env[name]);
// Fail rather than skip, so a run without Supabase can never look like a pass.
if (missing.length) throw new Error(`Integration tests need a real Supabase test project. Missing: ${missing.join(", ")}`);
if (process.env.ALLOW_TEST_DATA !== "true") {
  throw new Error("Integration tests write permanent records. Set ALLOW_TEST_DATA=true, and only for the TEST project.");
}

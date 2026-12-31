import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Set after the file is read, so no test can ever use the real Claude key or reach the real service.
// Port 9 answers nothing. A test that needs a reply starts its own pretend server.
process.env.ANTHROPIC_API_KEY = "made-up-key-for-tests";
process.env.ANTHROPIC_MODEL = "claude-sonnet-5-6";
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${process.env.CLAUDE_STUB_PORT ?? 9}`;

// The same for email. A test that needs a reply uses its own pretend server.
process.env.RESEND_API_KEY = "re_made_up_key_for_tests";
process.env.EMAIL_FROM = "Koya Proposal App <proposals@mail.reretooki.com>";
process.env.EMAIL_DOMAIN_VERIFIED = "true";
// Test accounts use example.com addresses, so replies go here instead.
process.env.EMAIL_REPLY_TO = "replies@example.com";
process.env.RESEND_BASE_URL = `http://127.0.0.1:${process.env.RESEND_STUB_PORT ?? 9}`;
process.env.RESEND_WEBHOOK_SECRET = "whsec_" + Buffer.from("made-up-webhook-secret-for-tests").toString("base64");
process.env.CRON_SECRET = "made-up-cron-secret-for-tests";

const required = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_DB_URL"];
const missing = required.filter((name) => !process.env[name]);
// Fail rather than skip, so a run without Supabase can never look like a pass.
if (missing.length) throw new Error(`Integration tests need a real Supabase test project. Missing: ${missing.join(", ")}`);
if (process.env.ALLOW_TEST_DATA !== "true") {
  throw new Error("Integration tests write permanent records. Set ALLOW_TEST_DATA=true, and only for the TEST project.");
}

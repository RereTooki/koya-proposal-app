import { defineConfig } from "@playwright/test";

// Real Claude, real money. Run only on purpose: LIVE_CLAUDE=1 LIVE_DIR=<folder outside the project>.
if (process.env.LIVE_CLAUDE !== "1" || !process.env.LIVE_DIR) throw new Error("Live tests need LIVE_CLAUDE=1 and LIVE_DIR");
process.loadEnvFile(".env.local");
if (process.env.ALLOW_TEST_DATA !== "true") throw new Error("Live tests write records. Use the test project only.");
// The tests can only be pointed at the project that the tracked migrations call the test project.
if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("mkopxofgucuxgzuyyzsm")) throw new Error("This is not the test project");

const next = (port: number, env: Record<string, string>) => ({
  command: `node node_modules/next/dist/bin/next start -p ${port}`, cwd: "../..", url: `http://localhost:${port}/login`,
  // These runs test Claude only, so email is switched off in them.
  reuseExistingServer: false, stdout: "pipe" as const, env: { ...env, RESEND_API_KEY: "", RESEND_BASE_URL: "http://127.0.0.1:9" },
});

export default defineConfig({
  testDir: ".",
  // One file at a time, so that asking for one never spends money on the other.
  testMatch: process.env.LIVE_SPEC ?? "live.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 300_000,
  reporter: "list",
  outputDir: `${process.env.LIVE_DIR}/results`,
  use: { baseURL: "http://localhost:3110", channel: "msedge" },
  webServer: [
    { command: "node tests/live/relay.ts 3120", cwd: "../..", url: "http://127.0.0.1:3120", reuseExistingServer: false, stdout: "pipe", env: { LIVE_LEDGER: `${process.env.LIVE_DIR}/relay.jsonl` } },
    // Straight to Claude, exactly as the app runs.
    next(3110, { ANTHROPIC_BASE_URL: "" }),
    // Through the relay, for a second record of the usage.
    next(3111, { ANTHROPIC_BASE_URL: "http://127.0.0.1:3120" }),
    // Straight to Claude with a key that is not real, to see a real refusal of the key.
    next(3112, { ANTHROPIC_BASE_URL: "", ANTHROPIC_API_KEY: "sk-ant-made-up-for-tests" }),
  ],
});

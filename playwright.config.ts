import { defineConfig } from "@playwright/test";
// The app under test talks to a pretend Claude server on this port, with a made-up key.
const stubPort = 3101;
// Loads .env.local and stops unless this is a real Supabase project that allows test data.
import "./tests/integration/setup";

const port = 3100;
// Email goes to a pretend Resend server on this computer, with a made-up key. The made-up settings
// from tests/integration/setup are passed on, so no test server can use a real one.
const mailPort = 3103;
const email = { APP_URL: `http://localhost:${port}`, RESEND_BASE_URL: `http://127.0.0.1:${mailPort}` };

/** Drives the production build in the installed Edge browser. Run `npm run build` first. */
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  workers: 3,
  // A page here makes about ten reads, one after another, of a database in Ireland. Measured from Nigeria on
  // 1 January 2027, a page took 3 to 8 seconds on an idle computer, so shorter limits fail on slow days (F54).
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, channel: "msedge", screenshot: "only-on-failure" },
  globalSetup: "./tests/integration/age-runs.ts",
  webServer: [
    { command: `node tests/resend-stub.ts ${mailPort}`, url: `http://127.0.0.1:${mailPort}/calls`, reuseExistingServer: false },
    { command: `node tests/claude-stub.ts ${stubPort}`, url: `http://127.0.0.1:${stubPort}/calls`, reuseExistingServer: false },
    { command: `node node_modules/next/dist/bin/next start -p ${port}`, url: `http://localhost:${port}/login`, reuseExistingServer: false,
      env: { ...email, ANTHROPIC_API_KEY: "made-up-key-for-tests", ANTHROPIC_MODEL: "claude-sonnet-5-6", ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}` } },
    // The same app with a Claude setting that is wrong and email not set up, to see what a person is told.
    { command: `node node_modules/next/dist/bin/next start -p ${port + 2}`, url: `http://localhost:${port + 2}/login`, reuseExistingServer: false,
      env: { ...email, EMAIL_DOMAIN_VERIFIED: "false", ANTHROPIC_API_KEY: "made-up-key-for-tests", ANTHROPIC_MODEL: "not-a-priced-model", ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}` } },
  ],
});

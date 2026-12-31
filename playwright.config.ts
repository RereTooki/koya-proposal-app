import { defineConfig } from "@playwright/test";
// The app under test talks to a pretend Claude server on this port, with a made-up key.
const stubPort = 3101;
// Loads .env.local and stops unless this is a real Supabase project that allows test data.
import "./tests/integration/setup";

const port = 3100;

/** Drives the production build in the installed Edge browser. Run `npm run build` first. */
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  workers: 3,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, channel: "msedge", screenshot: "only-on-failure" },
  globalSetup: "./tests/integration/age-runs.ts",
  webServer: [
    { command: `node tests/claude-stub.ts ${stubPort}`, url: `http://127.0.0.1:${stubPort}/calls`, reuseExistingServer: false },
    { command: `node node_modules/next/dist/bin/next start -p ${port}`, url: `http://localhost:${port}/login`, reuseExistingServer: false,
      env: { ANTHROPIC_API_KEY: "made-up-key-for-tests", ANTHROPIC_MODEL: "claude-sonnet-5-6", ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}` } },
    // The same app with a Claude setting that is wrong, to see what a person is told.
    { command: `node node_modules/next/dist/bin/next start -p ${port + 2}`, url: `http://localhost:${port + 2}/login`, reuseExistingServer: false,
      env: { ANTHROPIC_API_KEY: "made-up-key-for-tests", ANTHROPIC_MODEL: "not-a-priced-model", ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}` } },
  ],
});

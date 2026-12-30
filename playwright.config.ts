import { defineConfig } from "@playwright/test";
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
  webServer: { command: `node node_modules/next/dist/bin/next start -p ${port}`, url: `http://localhost:${port}/login`, reuseExistingServer: false },
});

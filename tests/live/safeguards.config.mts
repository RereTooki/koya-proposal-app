import { defineConfig } from "vitest/config";

// Real Claude, real money (never more than four US cents). Run only on purpose, and only once the owner has agreed to it:
// LIVE_CLAUDE=1 LIVE_DIR=<folder outside the project> npx vitest run --config tests/live/safeguards.config.mts
if (process.env.LIVE_CLAUDE !== "1" || !process.env.LIVE_DIR) throw new Error("Live tests need LIVE_CLAUDE=1 and LIVE_DIR");

const path = (relative: string) => new URL(relative, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
export default defineConfig({
  resolve: { alias: { "@": path("../../src"), "server-only": path("../empty.ts") } },
  test: { root: path("../.."), include: ["tests/live/safeguards.live.ts"], retry: 0, testTimeout: 400_000 },
});

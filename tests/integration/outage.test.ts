import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createProposal, saveProposal } from "@/app/(app)/proposals/actions";
import { toFormValues } from "@/lib/intake/form-values";
import { intake } from "./helpers";

// The save actions with the database out of reach. Who is signed in is pretended; the database call is real.
const user = vi.hoisted(() => ({ id: "0b8f0f0e-1d1d-4c4c-9a9a-111111111111", full_name: "Test Seller", role: "salesperson" }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => user }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }) }));
vi.spyOn(console, "error").mockImplementation(() => undefined);

describe("T74: the database is unavailable", () => {
  it("never reports a save that did not happen", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:9");
    try {
      const values = toFormValues({ ...intake, proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 500000000, max_minor: 500000000, note: "" } });
      const created = await createProposal({ userId: user.id, submissionKey: randomUUID(), values });
      const edited = await saveProposal({ userId: user.id, proposalId: randomUUID(), expectedVersion: 1, values });
      for (const result of [created, edited]) {
        expect(result.ok).toBe(false);
        expect(!result.ok && result.message).toMatch(/could not confirm|nothing was saved|unavailable/i);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

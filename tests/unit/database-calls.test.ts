import { beforeEach, expect, it, vi } from "vitest";

// What the app does when the database gives no answer, or undoes a request that met another one.
const replies: { data?: unknown; error: { code?: string; message: string } | null }[] = [];
const calls: string[] = [];
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: (name: string) => { calls.push(name); return { abortSignal: async () => replies.shift() }; } }) }));
const { callDatabase } = await import("@/lib/generation/runs");

beforeEach(() => { replies.length = calls.length = 0; });
const undone = { error: { code: "40P01", message: "deadlock detected" } }, lost = { error: { message: "fetch failed" } }, done = { data: "accept", error: null };

it.each([["a lost reply", lost], ["a request that was undone", undone]])("asks once more after %s", async (_, first) => {
  replies.push(first, done);
  expect(await callDatabase("complete_screening", {})).toBe("accept");
  replies.push(first, first, done);
  await expect(callDatabase("complete_screening", {})).rejects.toThrow();
  expect(calls).toHaveLength(4);
});
it("never repeats a call that must not be repeated, or one that was refused", async () => {
  replies.push(lost);
  await expect(callDatabase("start_generation", {}, false)).rejects.toThrow();
  replies.push({ error: { code: "P0001", message: "NOT_FOUND" } });
  await expect(callDatabase("complete_screening", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(calls).toHaveLength(2);
});

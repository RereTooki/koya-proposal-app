import { describe, expect, it } from "vitest";
import { ConfigurationError, serverEnv } from "@/lib/env";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SECRET_KEY: "sb_secret_x",
};

describe("server environment", () => {
  it("accepts complete settings", () => expect(serverEnv(valid)).toEqual(valid));

  it("names every bad variable without revealing values", () => {
    try {
      serverEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: "private-typo", SUPABASE_SECRET_KEY: " " });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect((error as ConfigurationError).variables).toEqual(["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"]);
      expect((error as Error).message).not.toContain("private-typo");
    }
  });
});

import { describe, expect, it } from "vitest";
import { claudeEnv, ConfigurationError, serverEnv } from "@/lib/env";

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

describe("T20 Claude settings", () => {
  const claude = { ANTHROPIC_API_KEY: "made-up-key", ANTHROPIC_MODEL: "claude-sonnet-5-6" };

  it("accepts a key and a priced model, ignoring spaces around them", () =>
    expect(claudeEnv({ ANTHROPIC_API_KEY: " made-up-key\r\n", ANTHROPIC_MODEL: "claude-sonnet-5-6 " })).toEqual(claude));

  it.each([
    ["both are missing", {}, ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL"]],
    ["the key is blank", { ...claude, ANTHROPIC_API_KEY: "  " }, ["ANTHROPIC_API_KEY"]],
    ["the key was pasted with a gap", { ...claude, ANTHROPIC_API_KEY: "private part" }, ["ANTHROPIC_API_KEY"]],
    ["the model has no known price", { ...claude, ANTHROPIC_MODEL: "private-model" }, ["ANTHROPIC_MODEL"]],
  ])("names the setting, not its value, when %s", (_case, source, variables) => {
    try {
      claudeEnv(source);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect((error as ConfigurationError).variables).toEqual(variables);
      expect((error as Error).message).not.toMatch(/private|made-up/);
    }
  });

  it("is not needed by the rest of the app", () => expect(serverEnv(valid)).toEqual(valid));
});

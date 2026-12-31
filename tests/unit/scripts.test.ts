import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// Made-up projects. Every case is refused, or stops, before anything is contacted.
const settings = (ref: string, extra = "") =>
  `NEXT_PUBLIC_SUPABASE_URL=https://${ref}.supabase.co\nSUPABASE_SECRET_KEY=key-${ref}\nSUPABASE_DB_URL=postgresql://postgres.${ref}:pw@pooler.invalid:5432/postgres\n${extra}`;
const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function run(script: string, files: Record<string, string>, args: string[], environment: Record<string, string> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "target-"));
  folders.push(cwd);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, name), text);
  const result = spawnSync(process.execPath, [resolve("scripts", script), ...args], { cwd, input: "", encoding: "utf8", env: { ...process.env, ...environment }, timeout: 20_000 });
  return { status: result.status, text: result.stdout + result.stderr };
}
const test = settings("testref", "ALLOW_TEST_DATA=true\n");

// Each test starts several programs, which is slow on a busy computer.
describe("T114 database scripts refuse to guess the project", { timeout: 60_000 }, () => {
  it.each([
    ["no live file", { ".env.local": test }, "was not found"],
    ["the live file points at the test project", { ".env.local": test, ".env.live.local": settings("testref") }, "points at the TEST project"],
    ["the two addresses are for different projects", { ".env.live.local": settings("liveref").replace("postgres.liveref", "postgres.testref") }, "not for the same project"],
    ["test data is allowed", { ".env.live.local": settings("liveref", "ALLOW_TEST_DATA=true\n") }, "Remove ALLOW_TEST_DATA"],
    ["nobody can confirm", { ".env.live.local": settings("liveref") }, "pass --confirm"],
  ] as [string, Record<string, string>, string][])("stops when %s", (_name, files, message) => {
    const { status, text } = run("migrate.mjs", files, ["--live"]);
    expect(status).toBe(1);
    expect(text).toContain(message);
    expect(text).not.toContain("Connected");
  });
  it("stops on a wrong confirmation, for migrations and for accounts", () => {
    const files = { ".env.local": test, ".env.live.local": settings("liveref") };
    for (const [script, args] of [["migrate.mjs", []], ["create-user.mjs", ["--email", "a@b.co", "--name", "A", "--role", "approver"]]] as const) {
      const { status, text } = run(script, files, ["--live", "--confirm", "testref", ...args]);
      expect([status, text.includes("did not match"), text.includes('PRODUCTION project "liveref"')]).toEqual([1, true, true]);
    }
  });
  it("reads only the file, not values left in the terminal", () => {
    const { text } = run("migrate.mjs", { ".env.live.local": settings("liveref") }, ["--live"], { NEXT_PUBLIC_SUPABASE_URL: "https://testref.supabase.co", SUPABASE_DB_URL: "postgresql://postgres.testref:pw@pooler.invalid/postgres" });
    expect(text).toContain('project "liveref"');
  });
});

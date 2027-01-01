import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { log, logFile, note, operation, REDACTED } from "@/lib/log";

let folder: string;
const printed: string[] = [];
const file = () => path.join(folder, "logs", "app.log");
const lines = () => readFileSync(file(), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "log-test-"));
  vi.stubEnv("LOG_DIR", path.join(folder, "logs"));
  vi.stubEnv("VERCEL", "");
  printed.length = 0;
  for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...items) => { printed.push(items.map(String).join(" ")); });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

// Made up for this test. Each must never appear in any output.
const planted = {
  apiKey: "sk-ant-api03-PLANTEDplanted0123456789abcdefghij",
  linkToken: "PlantedToken_abcdefghijklmnopqrstuvwxyz012345",
  email: "planted.person@example.com",
  phone: "+2348012345678",
  password: "planted-password",
  database: "postgresql://postgres:planted-pw@db.example.com:5432/postgres",
  link: "https://app.example.com/d/#PlantedToken",
  notes: "The client said their budget is tight",
  cookie: "sb-access-token=eyJPlanted",
};

describe("T95 the diagnostic log", () => {
  it("writes a normal event as one line of JSON with time, level and event, creating the folder", () => {
    expect(existsSync(path.join(folder, "logs"))).toBe(false);
    log("info", "proposal.create", { outcome: "ok", proposalId: "0f8fad5b-d9cb-469f-a165-70867728950e", durationMs: 12 });
    const [entry] = lines();
    expect(entry).toMatchObject({ level: "info", event: "proposal.create", outcome: "ok", proposalId: "0f8fad5b-d9cb-469f-a165-70867728950e", durationMs: 12 });
    expect(Date.parse(String(entry!.time))).not.toBeNaN();
    expect(printed).toHaveLength(1);
  });

  it("appends, and records a failed operation with its code, request ID and duration", async () => {
    log("info", "app.started", {});
    const result = await operation("email.send", {}, async () => {
      log("info", "email.attempt", { attempt: 1 });
      note({ code: "validation_error" });
      return { ok: false, message: "planted message that is not logged" };
    });
    expect(result.ok).toBe(false);
    const [first, attempt, closed] = lines();
    expect(first!.event).toBe("app.started");
    expect(closed).toMatchObject({ level: "warn", event: "email.send", outcome: "failed", code: "validation_error" });
    expect(closed!.requestId).toBe(attempt!.requestId);
    expect(typeof closed!.durationMs).toBe("number");
    expect(readFileSync(file(), "utf8")).not.toContain("planted message");
  });

  it("records a thrown error by name only, and passes it on", async () => {
    const thrown = new TypeError(`bad value ${planted.apiKey}`);
    await expect(operation("cron.daily", {}, async () => { throw thrown; })).rejects.toBe(thrown);
    expect(lines()[0]).toMatchObject({ level: "error", outcome: "error", errorName: "TypeError" });
    expect(readFileSync(file(), "utf8")).not.toContain("PLANTED");
  });

  it("treats an HTTP status of 400 or more as a failure", async () => {
    await operation("client_link.open", {}, async () => new Response(null, { status: 410 }));
    expect(lines()[0]).toMatchObject({ outcome: "failed", httpStatus: 410 });
  });

  it("never writes a planted secret, however it is passed in", () => {
    const error = Object.assign(new Error(`${planted.database} ${planted.apiKey}`), { code: planted.linkToken });
    log("error", "test.redaction", {
      ...planted, error,
      // Under fields that are allowed, the value itself is checked.
      code: planted.apiKey, status: planted.email, route: planted.link, errorName: planted.linkToken, digest: planted.phone,
      action: planted.database, section: planted.notes, model: planted.cookie,
      changed: { nested: planted.password, count: 2, deeper: { again: planted.linkToken } },
      missing: [planted.apiKey, planted.email],
      [planted.email]: "as a key",
    });
    log("info", planted.email, {});
    const written = readFileSync(file(), "utf8") + printed.join("\n");
    for (const value of Object.values(planted)) expect(written).not.toContain(value);
    expect(written).not.toMatch(/planted/i);
    expect(lines()[0]).toMatchObject({ apiKey: REDACTED, code: REDACTED, changed: { count: 2, nested: REDACTED } });
  });

  it("keeps the names of missing settings and database codes, which are safe and useful", () => {
    log("error", "app.not_configured", { missing: ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"], code: "LIMIT_SEND_HOURLY" });
    expect(lines()[0]).toMatchObject({ missing: ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"], code: "LIMIT_SEND_HOURLY" });
  });

  it("keeps a numeric error reference from Next.js", () => {
    log("error", "request.unhandled_error", { digest: "2813004765" });
    expect(lines()[0]).toMatchObject({ digest: "2813004765" });
  });

  it("carries on when the file cannot be written, and says so once", async () => {
    // A file where the folder should be.
    writeFileSync(path.join(folder, "blocked"), "");
    vi.stubEnv("LOG_DIR", path.join(folder, "blocked", "logs"));
    const result = await operation("proposal.create", {}, async () => ({ ok: true }));
    log("info", "app.started", {});
    expect(result).toEqual({ ok: true });
    expect(printed.filter((line) => line.includes("log.file_unavailable"))).toHaveLength(1);
    expect(printed.some((line) => line.includes("app.started"))).toBe(true);
  });

  it("writes no file on Vercel, only to the console", () => {
    vi.stubEnv("VERCEL", "1");
    expect(logFile()).toBeNull();
    log("info", "app.started", {});
    expect(existsSync(file())).toBe(false);
    expect(printed).toHaveLength(1);
  });
});

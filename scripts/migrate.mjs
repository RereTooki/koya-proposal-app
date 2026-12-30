// Applies each file in supabase/migrations once, in order. Safe to run again.
// --live   uses .env.live.local (production) and asks for confirmation before changing anything.
// --check  only reports what the database holds; it changes nothing.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import pg from "pg";
import { confirmLive, fail, loadTarget } from "./target.mjs";

const { values: options } = parseArgs({ options: { live: { type: "boolean" }, check: { type: "boolean" }, confirm: { type: "string" } } });
const { env, ref } = loadTarget(Boolean(options.live));
const url = env.SUPABASE_DB_URL;
if (!url || url.includes("your-project-ref")) fail("SUPABASE_DB_URL is not set. See docs/SETUP.md.");

const directory = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
if (options.live && !options.check) await confirmLive(ref, options.confirm);
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

try {
  await db.connect();
  console.log(`Connected to ${new URL(url).hostname}`);
  if (options.check) await report();
  else await migrate();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

async function report() {
  const one = async (sql) => (await db.query(sql)).rows[0];
  const exists = async (name) => (await one(`select to_regclass('${name}') is not null as yes`)).yes;
  const applied = (await exists("private.migrations")) ? (await db.query("select name from private.migrations order by name")).rows.map((row) => row.name) : [];
  for (const name of files) console.log(`${applied.includes(name) ? "Applied" : "PENDING"}: ${name}`);
  if (await exists("public.proposals")) {
    const counts = await one(`select (select count(*) from auth.users) as accounts,
      (select count(*) from auth.users where email like 'test-%@example.com') as test_accounts,
      (select count(*) from public.profiles where role = 'approver') as approvers,
      (select count(*) from public.proposals) as proposals,
      (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity) as tables_without_rls`);
    for (const [name, value] of Object.entries(counts)) console.log(`${name.replaceAll("_", " ")}: ${value}`);
  }
  const settings = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "")}/auth/v1/settings`, { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" } });
  console.log(settings.ok ? `public sign-up: ${(await settings.json()).disable_signup ? "disabled" : "ENABLED - turn it off"}` : `public sign-up: could not be read (${settings.status}); check the publishable key`);
  console.log("Nothing was changed.");
}

async function migrate() {
  await db.query("select pg_advisory_lock(727274)");
  await db.query("create schema if not exists private");
  await db.query("create table if not exists private.migrations (name text primary key, checksum text not null, applied_at timestamptz not null default now())");
  const applied = new Map((await db.query("select name, checksum from private.migrations")).rows.map((row) => [row.name, row.checksum]));

  for (const name of files) {
    // Ignore line-ending differences between Windows and other systems.
    const sql = (await readFile(new URL(name, directory), "utf8")).replaceAll("\r\n", "\n");
    const checksum = createHash("sha256").update(sql).digest("hex");
    if (applied.has(name)) {
      if (applied.get(name) !== checksum) throw new Error(`${name} was edited after it was applied. Add a new migration instead.`);
      console.log(`Already applied: ${name}`);
      continue;
    }
    await db.query("begin");
    try {
      await db.query(sql);
      await db.query("insert into private.migrations (name, checksum) values ($1, $2)", [name, checksum]);
      await db.query("commit");
      console.log(`Applied: ${name}`);
    } catch (error) {
      await db.query("rollback");
      throw new Error(`${name} failed and was fully undone: ${error.message}`);
    }
  }
  console.log("Database is up to date.");
}

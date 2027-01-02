// Saves every application record, and the list of accounts, to one file in backups/.
// The free plan has no automatic backups. Passwords are not exported.
// The file holds client information: keep it private. It is ignored by Git.
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import pg from "pg";
import { fail, loadTarget } from "./target.mjs";

const { values } = parseArgs({ options: { live: { type: "boolean" } } });
const { env, ref } = loadTarget(Boolean(values.live));
if (!env.SUPABASE_DB_URL) fail("SUPABASE_DB_URL is not set.");

const db = new pg.Client({ connectionString: env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
try {
  await db.connect();
  // One moment in time, so rows that refer to each other agree.
  await db.query("begin transaction isolation level repeatable read read only");
  const data = {};
  const queries = {
    accounts: "select id, email, created_at from auth.users order by created_at",
    profiles: "select * from public.profiles order by created_at",
    proposals: "select * from public.proposals order by created_at",
    proposal_versions: "select * from public.proposal_versions order by proposal_id, version_number",
    approval_requests: "select * from public.approval_requests order by submitted_at",
    generation_runs: "select * from public.generation_runs order by created_at, id",
    input_screenings: "select * from public.input_screenings order by created_at, id",
    audit_events: "select * from public.audit_events order by id",
    materials: "select * from public.materials order by created_at, id",
    exports: "select * from public.exports order by created_at, id",
    client_links: "select * from public.client_links order by created_at, id",
    deliveries: "select * from public.deliveries order by created_at, id",
    delivery_events: "select * from public.delivery_events order by received_at, id",
    migrations: "select name, checksum from private.migrations order by name",
  };
  // A backup is taken before migration 0005 is applied, when this table does not exist yet.
  if (!(await db.query("select to_regclass('public.generation_runs') as found")).rows[0].found) {
    delete queries.generation_runs;
    console.log("generation_runs does not exist yet, so it is not in this backup.");
  }
  // Added by migration 0008. The stored files themselves are not in this backup.
  if (!(await db.query("select to_regclass('public.materials') as found")).rows[0].found) {
    for (const name of ["materials", "exports", "client_links"]) delete queries[name];
    console.log("Migration 0008 is not applied, so there are no file or link records to back up.");
  }
  if (!(await db.query("select to_regclass('public.deliveries') as found")).rows[0].found) {
    delete queries.deliveries;
    delete queries.delivery_events;
    console.log("Migration 0009 is not applied, so there are no delivery records to back up.");
  }
  if (!(await db.query("select to_regclass('public.input_screenings') as found")).rows[0].found) {
    delete queries.input_screenings;
    console.log("Migration 0011 is not applied, so there are no checks of call details to back up.");
  }
  for (const [name, sql] of Object.entries(queries)) data[name] = (await db.query(sql)).rows;
  await db.query("commit");
  const file = `backups/${ref}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  await mkdir("backups", { recursive: true });
  await writeFile(file, JSON.stringify({ project: ref, exported_at: new Date().toISOString(), ...data }, null, 1), { flag: "wx" });
  console.log(`Saved ${file}`);
  console.log(Object.entries(data).map(([name, rows]) => `${name}: ${rows.length}`).join(", "));
} catch (error) {
  console.error(`The backup failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}

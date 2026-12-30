// Applies each file in supabase/migrations once, in order. Safe to run again.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.SUPABASE_DB_URL;
if (!url || url.includes("your-project-ref")) {
  console.error("SUPABASE_DB_URL is not set. See docs/SETUP.md.");
  process.exit(1);
}

const directory = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

try {
  await db.connect();
  console.log(`Connected to ${new URL(url).hostname}`);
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
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

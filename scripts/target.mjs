// Decides which Supabase project a script is about to touch, and refuses when unsure.
//
// The pooler address is the same for every project in a region, so it cannot tell them apart.
// The project reference can: it is in the project's web address and in the database user name.
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseEnv } from "node:util";

const TEST_FILE = ".env.local";
const LIVE_FILE = ".env.live.local";

export function fail(message) {
  console.error(message);
  process.exit(1);
}

const read = (file) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : null);

const urlRef = (url) => /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(url ?? "")?.[1] ?? null;

function databaseRef(connection) {
  try {
    const { username, hostname } = new URL(connection);
    return /^postgres\.([a-z0-9]+)$/.exec(username)?.[1] ?? /^db\.([a-z0-9]+)\.supabase\.co$/.exec(hostname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Returns the settings for one project. Values come only from the named file, so a variable
 * left over in the terminal cannot redirect a live command (or a test one).
 */
export function loadTarget(live) {
  const file = live ? LIVE_FILE : TEST_FILE;
  const env = read(file) ?? fail(`${file} was not found. See docs/${live ? "DEPLOYMENT" : "SETUP"}.md.`);
  const ref = urlRef(env.NEXT_PUBLIC_SUPABASE_URL);
  if (!ref || ref === "your") fail(`NEXT_PUBLIC_SUPABASE_URL in ${file} is not a Supabase project address.`);
  if (env.SUPABASE_DB_URL && databaseRef(env.SUPABASE_DB_URL) !== ref) {
    fail(`SUPABASE_DB_URL and NEXT_PUBLIC_SUPABASE_URL in ${file} are not for the same project. Nothing was changed.`);
  }
  if (live) {
    const test = read(TEST_FILE);
    if (test && urlRef(test.NEXT_PUBLIC_SUPABASE_URL) === ref) fail(`${LIVE_FILE} points at the TEST project. Nothing was changed.`);
    if (test?.SUPABASE_SECRET_KEY && test.SUPABASE_SECRET_KEY === env.SUPABASE_SECRET_KEY) fail("The live file holds the test secret key. Nothing was changed.");
    if (env.ALLOW_TEST_DATA === "true") fail(`Remove ALLOW_TEST_DATA from ${LIVE_FILE}. Test data must never be written to the live project.`);
  }
  console.log(`Target: ${live ? "PRODUCTION" : "test"} project "${ref}" (from ${file})`);
  return { env, ref };
}

/** A live change goes ahead only after the project reference is typed, or passed with --confirm. */
export async function confirmLive(ref, given) {
  let answer = given;
  if (answer === undefined) {
    if (!process.stdin.isTTY) fail("Run this in a terminal, or pass --confirm followed by the project reference. Nothing was changed.");
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    answer = await prompt.question("Check that this matches your PRODUCTION project's web address, then type the reference to continue: ");
    prompt.close();
  }
  if (answer.trim() !== ref) fail("The reference did not match. Nothing was changed.");
}

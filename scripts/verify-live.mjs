// Read-only checks of a deployed site, made as a signed-out visitor.
// Usage: npm run verify:live -- https://your-app.vercel.app
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const site = process.argv[2]?.replace(/\/$/, "");
if (!site?.startsWith("http")) {
  console.error("Usage: npm run verify:live -- https://your-app.vercel.app");
  process.exit(1);
}
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};
const get = (path) => fetch(site + path, { redirect: "manual", signal: AbortSignal.timeout(20_000) });

try {
  const login = await get("/login");
  const html = await login.text();
  check("Sign-in page loads", login.status === 200 && html.includes("Sign in"), `status ${login.status}`);
  for (const header of ["x-content-type-options", "x-frame-options", "content-security-policy", "referrer-policy"]) {
    check(`Header ${header}`, login.headers.has(header));
  }
  for (const path of ["/dashboard", "/proposals/new", "/proposals/00000000-0000-4000-8000-000000000000", "/proposals/00000000-0000-4000-8000-000000000000/versions"]) {
    const response = await get(path);
    check(`Signed out, ${path} goes to sign-in`, response.status >= 300 && response.status < 400 && (response.headers.get("location") ?? "").includes("/login"), `status ${response.status}`);
  }

  // Every script the sign-in page loads is searched for secrets from either environment.
  const secrets = [];
  for (const file of [".env.local", ".env.live.local"]) {
    if (!existsSync(file)) continue;
    const env = parseEnv(readFileSync(file, "utf8"));
    if (env.SUPABASE_SECRET_KEY) secrets.push(env.SUPABASE_SECRET_KEY);
    if (env.SUPABASE_DB_URL) secrets.push(decodeURIComponent(new URL(env.SUPABASE_DB_URL).password));
    if (env.ANTHROPIC_API_KEY) secrets.push(env.ANTHROPIC_API_KEY);
  }
  const scripts = [...new Set([...html.matchAll(/\/_next\/static\/[^"'\\\s)]+\.js/g)].map((match) => match[0]))];
  let found = false;
  for (const text of [html, ...(await Promise.all(scripts.map(async (path) => (await get(path)).text())))]) {
    if (secrets.some((secret) => secret && text.includes(secret)) || /sb_secret_[A-Za-z0-9_-]{10,}/.test(text)) found = true;
  }
  check("No secret in the page or its scripts", !found && scripts.length > 0, `${scripts.length} scripts, ${secrets.length} known secrets`);
} catch (error) {
  check("The site can be reached", false, error.message);
}
console.log(failed ? `${failed} check(s) failed.` : "All checks passed.");
process.exitCode = failed ? 1 : 0;

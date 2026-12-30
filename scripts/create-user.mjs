// Creates an account, or changes the role of an existing one.
// Usage: npm run user:create -- --email a@example.com --name "Ada Obi" --role approver
// Add nothing for the test project; `npm run user:create:live` for production.
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { confirmLive, loadTarget } from "./target.mjs";

const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string" }, live: { type: "boolean" }, confirm: { type: "string" } } });
const email = values.email?.trim().toLowerCase();
const { name, role } = values;
if (!email || !name?.trim() || !["salesperson", "approver"].includes(role ?? "")) {
  console.error('Usage: npm run user:create -- --email a@example.com --name "Ada Obi" --role salesperson|approver');
  process.exit(1);
}

const { env, ref } = loadTarget(Boolean(values.live));
if (values.live && email.endsWith("@example.com") && email.startsWith("test-")) {
  console.error("Test accounts are not created in production.");
  process.exit(1);
}
if (values.live) await confirmLive(ref, values.confirm);

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Supabase settings are missing. See docs/SETUP.md.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

async function findUser() {
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const match = data.users.find((user) => user.email === email);
    if (match || data.users.length < 200) return match;
  }
}

try {
  let user = await findUser();
  let password;
  if (!user) {
    password = randomBytes(15).toString("base64url");
    const { data, error } = await supabase.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name.trim() },
    });
    if (error) throw error;
    user = data.user;
  }
  const { data, error } = await supabase.from("profiles").update({ full_name: name.trim(), role }).eq("id", user.id).select("id");
  if (error) throw error;
  if (data.length !== 1) throw new Error("The account has no profile. Run the database migration first.");
  console.log(`${password ? "Created" : "Updated"}: ${email} (${role})`);
  if (password) console.log(`Password, shown once: ${password}\nSave it in your password manager. Do not paste it into a chat.`);
} catch (error) {
  console.error(`Could not set up the account: ${error.message}`);
  process.exitCode = 1;
}

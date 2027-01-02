import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const options = { auth: { persistSession: false, autoRefreshToken: false } };

export const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, options);
export const newVisitor = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, options);

export type TestUser = { id: string; client: SupabaseClient; email: string; password: string };

/** A real Supabase account, signed in with a password that exists only for this run. */
export async function signedInUser(label: string, role: "salesperson" | "approver"): Promise<TestUser> {
  const email = `test-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const password = randomBytes(18).toString("base64url");
  // The role in user_metadata must be ignored by the database.
  const created = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: `Test ${label}`, role: "approver" },
  });
  if (created.error) throw created.error;
  if (role === "approver") await setRole(created.data.user.id, role);
  const client = newVisitor();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { id: created.data.user.id, client, email, password };
}

export async function setRole(id: string, role: "salesperson" | "approver") {
  const { data, error } = await admin.from("profiles").update({ role }).eq("id", id).select("id");
  if (error || data.length !== 1) throw error ?? new Error("Profile not found");
}

/** Direct database access, used only to inject faults and inspect results. */
export async function withDatabase<T>(work: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

export const intake = {
  client_name: "Amara Cole", client_email: "amara@example.com", company_name: "Test Harbour Ltd",
  date_of_call: "2026-12-20", salesperson_name: "Test Seller", client_needs_summary: "Orders are tracked by hand.",
  project_scope: "An order tracking portal.", goals_and_objectives: "Fewer missed orders.", recommended_services: "Design and build.",
};
export const sections = {
  introduction: "Thank you.", project_scope: "A portal.", recommended_approach: "Two phases.", deliverables: "- Portal",
  timeline: "See confirmed term.", pricing: "See confirmed term.", next_steps: "Reply to agree.",
};
export const terms = [
  { id: "price", type: "price", status: "confirmed", value: { currency: "NGN", min_minor: 500000000, max_minor: 500000000 } },
  { id: "timeline", type: "duration", status: "confirmed", value: { text: "8 weeks" } },
];

export async function createProposal(ownerId: string, key = randomUUID()): Promise<string> {
  const { data, error } = await admin.rpc("create_proposal", { p_actor_id: ownerId, p_submission_key: key, p_intake: intake });
  if (error) throw error;
  return data[0].proposal_id;
}

export function saveVersion(actorId: string, proposalId: string, expected: number, changes: Record<string, unknown> = {}) {
  return admin.rpc("save_version", {
    p_actor_id: actorId, p_proposal_id: proposalId, p_expected_version: expected, p_change_kind: "manual_edit",
    p_intake: intake, p_sections: sections, p_terms: terms, p_sources: [], p_flags: [], ...changes,
  });
}

/** The value the database works out for the files in use. Written again here, so that the two are compared. */
export async function filesHash(proposalId: string): Promise<string> {
  const { data, error } = await admin.from("materials").select("id, status, content_hash").eq("proposal_id", proposalId).is("removed_at", null).order("id");
  if (error) throw error;
  return createHash("sha256").update(data.map((row) => `${row.id}:${row.status}:${row.content_hash ?? ""}`).join(","), "utf8").digest("hex");
}
/**
 * Records that the details of a version were accepted, for tests that call the database without the app. It is dated two
 * days ago, so it takes no place under the real limits. Tests of the check itself never use it.
 */
export const acceptDetails = (proposalId: string, versionId: string | null = null) => withDatabase((db) => db.query(
  `insert into public.input_screenings (proposal_id, requested_by, base_version, input_hash, status, fields, findings, model, reserved_micros, created_at, finished_at)
   select p.id, p.owner_id, v.version_number, private.screening_hash(v.intake), 'accept', '{}', '{"instructions": [], "contradictions": []}', 'test-fixture', 1, now() - interval '2 days', now() - interval '2 days'
   from public.proposals p join public.proposal_versions v on v.proposal_id = p.id
   where p.id = $1 and case when $2::uuid is null then v.version_number = p.current_version else v.id = $2 end on conflict do nothing`, [proposalId, versionId]));

/** Submits a version as the server does, after the files were compared and the details were accepted. */
export async function submitVersion(user: { id: string }, proposalId: string, versionId: string, confirmed: string[] = ["price", "timeline"], changes: Record<string, unknown> = {}) {
  const version = await admin.from("proposal_versions").select("content_hash").eq("id", versionId).single();
  if (version.error) throw version.error;
  await acceptDetails(proposalId, versionId);
  return admin.rpc("submit_for_approval", {
    p_actor_id: user.id, p_proposal_id: proposalId, p_version_id: versionId, p_content_hash: version.data.content_hash, p_confirmed_term_ids: confirmed,
    p_files_hash: await filesHash(proposalId), p_files_compared: true, ...changes,
  });
}

/** Creates a complete proposal and submits version 2 for approval. */
export async function submittedProposal(owner: TestUser) {
  const proposalId = await createProposal(owner.id);
  const saved = await saveVersion(owner.id, proposalId, 1);
  if (saved.error) throw saved.error;
  const versionId: string = saved.data[0].version_id;
  const submitted = await submitVersion(owner, proposalId, versionId);
  if (submitted.error) throw submitted.error;
  const version = await owner.client.from("proposal_versions").select("content_hash").eq("id", versionId).single();
  if (version.error) throw version.error;
  const requestId: string = submitted.data;
  const decision = { p_request_id: requestId, p_version_id: versionId, p_content_hash: version.data.content_hash as string };
  return { proposalId, versionId, requestId, decision };
}

/** The request the client link page makes. */
export const linkRequest = (token: unknown, headers: Record<string, string> = {}) => new Request("http://localhost/d", {
  method: "POST", body: JSON.stringify({ token }),
  headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost", "sec-fetch-site": "same-origin", ...headers },
});

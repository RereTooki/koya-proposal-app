import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { generateProposal, type Options } from "@/lib/generation/generate";
import type { WrittenSection } from "@/lib/generation/visible";
import { startStub } from "../claude-stub";
import { admin, intake, signedInUser, withDatabase, type TestUser } from "./helpers";

export let stub: Awaited<ReturnType<typeof startStub>>;
export let owner: TestUser, other: TestUser, approver: TestUser;
export const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
beforeAll(async () => {
  stub = await startStub();
  [owner, other, approver] = await Promise.all([signedInUser("genowner", "salesperson"), signedInUser("genother", "salesperson"), signedInUser("genapprover", "approver")]);
});
afterAll(() => stub.stop());

export type Made = { id: string; company: string; user: TestUser };

/** Each group of tests has its own salesperson, because ten generations an hour is a real limit here too. */
export const useNewOwner = () => beforeAll(async () => { owner = await signedInUser("genowner", "salesperson"); });

/** A new draft whose call details tell the pretend server how to behave. */
export async function draft(behaviour: string, user = owner, changes: Record<string, unknown> = {}): Promise<Made> {
  const company = `Gen ${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc("create_proposal", {
    p_actor_id: user.id, p_submission_key: randomUUID(),
    p_intake: { ...intake, company_name: company, client_needs_summary: `Orders are missed because staff copy them by hand. [[stub:${behaviour}]]`, ...changes },
  });
  if (error) throw error;
  return { id: data[0].proposal_id, company, user };
}

export const generate = (made: Made, more: { key?: string; version?: number; replaceEdited?: boolean; section?: WrittenSection; as?: TestUser; role?: "salesperson" | "approver" } & Options = {}) => {
  const { key = randomUUID(), version = 1, replaceEdited = false, section, as = made.user, role = "salesperson", ...options } = more;
  return generateProposal(as.client, { id: as.id, full_name: "Test", role }, { proposalId: made.id, requestKey: key, expectedVersion: version, replaceEdited, section },
    { claude: { apiKey: "made-up-key-for-tests", model: "claude-sonnet-5-6", baseURL: stub.url }, retryWaitMs: 10, ...options });
};

export const versions = async (id: string) => {
  const { data, error } = await admin.from("proposal_versions").select("*").eq("proposal_id", id).order("version_number");
  if (error) throw error;
  return data;
};
export const runs = async (id: string) => {
  const { data, error } = await admin.from("generation_runs").select("*").eq("proposal_id", id).order("created_at");
  if (error) throw error;
  return data;
};
export const audit = async (id: string) => {
  const { data, error } = await admin.from("audit_events").select("action, details, version_id").eq("proposal_id", id).order("id");
  if (error) throw error;
  return data;
};
export const proposal = async (id: string) => (await admin.from("proposals").select("*").eq("id", id).single()).data!;

/** Nothing about the proposal may differ after a failure. */
export async function unchangedBy(made: Made, work: () => Promise<unknown>) {
  const before = [await versions(made.id), await proposal(made.id)];
  await work();
  expect([await versions(made.id), await proposal(made.id)]).toEqual(before);
}

export const forceExpiry = (id: string) => withDatabase((db) => db.query("update public.generation_runs set expires_at = now() - interval '1 second' where proposal_id = $1 and status = 'running'", [id]));
export const waitForCall = (made: Made) => vi.waitFor(() => expect(stub.callsFor(made.company)).toHaveLength(1), { timeout: 15_000, interval: 25 });

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as cron } from "@/app/api/cron/daily/route";
import { POST as webhook } from "@/app/api/webhooks/resend/route";
import { POST as openLink } from "@/app/d/route";
import { createFinalDocument, sha256 } from "@/lib/documents/store";
import { previewDelivery, retryDelivery, sendProposal } from "@/lib/email/delivery";
import type { EmailMessage, EmailProvider } from "@/lib/email/provider";
import { resendProvider } from "@/lib/email/resend";
import { emailSettings, type EmailSettings } from "@/lib/email/settings";
import { signedEvent } from "../fixtures/webhook";
import { startResendStub } from "../resend-stub";
import { admin, linkRequest, intake, newVisitor, saveVersion, signedInUser, submittedProposal, withDatabase, type TestUser, submitVersion } from "./helpers";

// Delivery against the real database and storage, with a pretend Resend server. No email leaves this computer.

let owner: TestUser, other: TestUser, approver: TestUser;
let stub: Awaited<ReturnType<typeof startResendStub>>;
let settings: EmailSettings;
let deps: { settings: EmailSettings; provider: EmailProvider };
const logged: string[] = [];
for (const method of ["log", "error", "warn", "info", "debug"] as const) {
  vi.spyOn(console, method).mockImplementation((...values: unknown[]) => void logged.push(values.map(String).join(" ")));
}

beforeAll(async () => {
  [owner, other, approver] = await Promise.all([signedInUser("mailowner", "salesperson"), signedInUser("mailother", "salesperson"), signedInUser("mailapprover", "approver")]);
  stub = await startResendStub(0);
  const found = emailSettings();
  if ("missing" in found) throw new Error(`Test settings are incomplete: ${found.missing.join(", ")}`);
  settings = { ...found, baseURL: stub.url };
  deps = { settings, provider: resendProvider({ apiKey: settings.apiKey, baseURL: stub.url }) };
});
afterAll(async () => { await stub.close(); });
// The limit of 10 an hour is real. Tests that are not about it give the owner a fresh hour.
beforeEach(async () => {
  await withDatabase((db) => db.query("update public.deliveries set last_attempt_at = now() - interval '2 hours' where created_by = $1", [owner?.id]));
});

const companyFor = (marker: string) => `Mail ${marker ? `[[mail:${marker}]] ` : ""}${randomUUID().slice(0, 8)}`;

/** An approved proposal with its PDF, made through the real functions. */
async function approved(marker = "") {
  const made = await submittedProposal(owner);
  let { versionId, decision } = made;
  if (marker) {
    // A second submission whose company name tells the pretend server what to do.
    expect((await approver.client.rpc("decide_approval", { ...decision, p_decision: "rejected", p_comment: "Rename the company." })).error).toBeNull();
    const saved = await saveVersion(owner.id, made.proposalId, 2, { p_intake: { ...intake, company_name: companyFor(marker) } });
    if (saved.error) throw saved.error;
    versionId = saved.data[0].version_id;
    const submitted = await submitVersion(owner, made.proposalId, versionId, ["price", "timeline"]);
    if (submitted.error) throw submitted.error;
    const version = await owner.client.from("proposal_versions").select("content_hash").eq("id", versionId).single();
    decision = { p_request_id: submitted.data, p_version_id: versionId, p_content_hash: version.data!.content_hash };
  }
  expect((await approver.client.rpc("decide_approval", { ...decision, p_decision: "approved", p_comment: null })).error).toBeNull();
  expect(await createFinalDocument(owner.id, versionId)).toEqual({ ok: true });
  const file = (await admin.from("exports").select("*").eq("version_id", versionId).single()).data!;
  return { proposalId: made.proposalId, versionId, file };
}
type Approved = Awaited<ReturnType<typeof approved>>;
const send = (made: Approved, changes: Partial<Parameters<typeof sendProposal>[0]> = {}, using = deps) =>
  sendProposal({ userId: owner.id, replyTo: owner.email, exportId: made.file.id, recipient: intake.client_email, attach: true, ...changes }, using);
const rows = async (made: Approved) => (await admin.from("deliveries").select("*").eq("proposal_id", made.proposalId).order("created_at")).data!;
const only = async (made: Approved) => (await rows(made))[0]!;
const actions = async (made: Approved) => (await admin.from("audit_events").select("action").eq("proposal_id", made.proposalId).like("action", "delivery.%").order("id")).data!.map((item) => item.action);
const callsFor = (id: string) => stub.calls.filter((call) => call.key === `delivery/${id}`);
const post = (event: ReturnType<typeof signedEvent>) => webhook(new Request("http://localhost/api/webhooks/resend", { method: "POST", headers: event.headers, body: event.body }));
const event = async (type: string, row: { id: string; provider_id: string | null }, at?: Date) =>
  post(signedEvent(type, { email_id: row.provider_id ?? `late_${row.id}`, tags: { delivery_id: row.id } }, { at }));
const resolve = (id: string, outcome: string, note = "Looked it up in the Resend dashboard.", actor = owner.id) =>
  admin.rpc("resolve_delivery", { p_actor_id: actor, p_delivery_id: id, p_outcome: outcome, p_note: note });
/** Makes a delivery look a day old. The guard that forbids this is lifted only here. */
const age = (id: string) => withDatabase(async (db) => {
  await db.query("begin");
  await db.query("alter table public.deliveries disable trigger deliveries_frozen");
  await db.query("update public.deliveries set first_attempt_at = now() - interval '24 hours' where id = $1", [id]);
  await db.query("alter table public.deliveries enable trigger deliveries_frozen");
  await db.query("commit");
});

describe("sending the approved proposal", () => {
  it("T87, T89, T88/T90 (simulated): sends the approved PDF and link once and records it as Accepted", async () => {
    const made = await approved();
    const preview = await previewDelivery(made.file.id, settings.from, owner.email);
    expect(await send(made)).toEqual({ ok: true, status: "accepted" });
    const row = await only(made);
    expect(row).toMatchObject({ status: "accepted", recipient: intake.client_email, version_id: made.versionId, attempts: 1, created_by: owner.id, pdf_sha256: made.file.sha256 });
    expect(row.provider_id).toMatch(/^stub_/);
    expect(row.accepted_at).not.toBeNull();
    expect(await actions(made)).toEqual(["delivery.requested", "delivery.accepted"]);
    const [call] = callsFor(row.id);
    expect(call!.body).toMatchObject({ from: settings.from, to: [intake.client_email], reply_to: owner.email, subject: preview!.subject });
    expect(sha256(Buffer.from(call!.body.attachments![0]!.content, "base64"))).toBe(made.file.sha256);
    expect(call!.body.attachments![0]!.filename).toBe(preview!.attachment.filename);
    const link = /http\S+\/d\/#(\S+)/.exec(call!.body.text)!;
    expect(call!.body.text.replace(link[0], "[secure link, created when you send]")).toBe(preview!.body);
    const opened = await openLink(linkRequest(link[1]));
    expect(opened.status).toBe(200);
    expect(sha256(new Uint8Array(await opened.arrayBuffer()))).toBe(made.file.sha256);
    // Only a hash of the token is stored, anywhere.
    const stored = JSON.stringify([await rows(made), (await admin.from("client_links").select("*").eq("proposal_id", made.proposalId)).data]);
    expect(stored).not.toContain(link[1]);
    // T95: nothing private is logged.
    for (const secret of [settings.apiKey, link[1]!, call!.body.text, intake.client_email, call!.body.attachments![0]!.content.slice(0, 40)]) {
      expect(logged.join("\n")).not.toContain(secret);
    }
  });

  it("an approval cannot be withdrawn once an email was accepted, or may have been, and one that was not sent does not prevent it", async () => {
    const withdraw = async (made: Approved) => {
      const { data } = await admin.from("approval_requests").select("id, content_hash").eq("version_id", made.versionId).single();
      return approver.client.rpc("withdraw_approval", { p_request_id: data!.id, p_version_id: made.versionId, p_content_hash: data!.content_hash, p_reason: "The price was agreed differently." });
    };
    const sent = await approved();
    expect(await send(sent)).toMatchObject({ ok: true });
    expect((await withdraw(sent)).error?.message).toBe("ALREADY_EMAILED");
    const lost = await approved("drop");
    await send(lost);
    expect((await only(lost)).status).toBe("unknown");
    expect((await withdraw(lost)).error?.message).toBe("ALREADY_EMAILED");
    const refused = await approved("reject");
    await send(refused);
    expect((await only(refused)).status).toBe("failed");
    expect((await withdraw(refused)).error).toBeNull();
    // The provider is never asked again for a version whose approval is gone.
    const calls = stub.calls.length;
    expect(await send(refused)).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect(stub.calls).toHaveLength(calls);
  });

  it("T56: two sends at once, and a third later, make one delivery and one request", async () => {
    const made = await approved();
    const both = await Promise.all([send(made), send(made)]);
    expect(both.filter((result) => result.ok)).toHaveLength(1);
    expect(await send(made)).toMatchObject({ ok: false, code: "already_sending" });
    const all = await rows(made);
    expect(all).toHaveLength(1);
    expect(callsFor(all[0]!.id)).toHaveLength(1);
    expect((await admin.from("client_links").select("id").eq("proposal_id", made.proposalId)).data).toHaveLength(1);
  });

  it("T05, T45: nothing is requested for unapproved or edited work, or for another address", async () => {
    const before = stub.calls.length;
    const pending = await submittedProposal(owner);
    expect(await createFinalDocument(owner.id, pending.versionId)).toMatchObject({ code: "NOT_APPROVED" });
    expect(await sendProposal({ userId: owner.id, replyTo: null, exportId: randomUUID(), recipient: intake.client_email, attach: true }, deps)).toMatchObject({ code: "NOT_APPROVED" });
    const made = await approved();
    expect(await send(made, { recipient: "someone.else@example.com" })).toMatchObject({ ok: false, code: "RECIPIENT_CHANGED" });
    expect((await saveVersion(owner.id, made.proposalId, 2, { p_intake: { ...intake, client_email: "new@example.com" } })).error).toBeNull();
    expect(await send(made)).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect(await send(made, { recipient: "new@example.com" })).toMatchObject({ ok: false, code: "NOT_APPROVED" });
    expect(stub.calls.length).toBe(before);
    expect(await rows(made)).toEqual([]);
  });

  it("a PDF that no longer matches its fingerprint is not sent (PDF hash)", async () => {
    const made = await approved();
    expect((await admin.storage.from("documents").upload(made.file.storage_path, new TextEncoder().encode("%PDF-1.7 other"), { contentType: "application/pdf", upsert: true })).error).toBeNull();
    const before = stub.calls.length;
    expect(await send(made)).toMatchObject({ ok: false, code: "altered" });
    expect(stub.calls.length).toBe(before);
    expect(await rows(made)).toEqual([]);
  });

  it("T91: a PDF over the limit is stopped with the size and limit, and the link alone can be sent", async () => {
    const made = await approved();
    const before = stub.calls.length;
    const refused = await send(made, {}, { ...deps, maxEncodedBytes: 1000 } as typeof deps);
    expect(refused).toMatchObject({ ok: false, code: "pdf_too_large" });
    expect(!refused.ok && refused.message).toMatch(/MB after encoding, over the limit of .* MB/);
    expect(stub.calls.length).toBe(before);
    expect(await send(made, { attach: false }, { ...deps, maxEncodedBytes: 1000 } as typeof deps)).toMatchObject({ ok: true });
    const call = stub.calls.at(-1)!;
    expect(call.body.attachments).toBeUndefined();
    expect(call.body.text).not.toContain("attached");
    expect((await only(made)).attach_pdf).toBe(false);
  });

  it.each([["reject", "validation_error"], ["quota", "daily_quota_exceeded"]])("T55, T92, T101: %s is shown as Failed with the reason, and can be sent again", async (marker, code) => {
    const made = await approved(marker);
    const first = await send(made);
    expect(first).toMatchObject({ ok: false, status: "failed", code });
    expect(await only(made)).toMatchObject({ status: "failed", error_code: code, accepted_at: null, provider_id: null });
    expect(await actions(made)).toEqual(["delivery.requested", "delivery.failed"]);
    expect(await send(made)).toMatchObject({ status: "failed" });
    expect(await rows(made)).toHaveLength(2);
    expect(logged.join("\n")).not.toContain("pretend refusal");
  });

  it("T57, T93: a lost reply is Unknown; nothing is resent until asked, and the retry is identical", async () => {
    const made = await approved("drop");
    expect(await send(made)).toMatchObject({ ok: false, status: "unknown" });
    const row = await only(made);
    expect(row.status).toBe("unknown");
    expect(await send(made)).toMatchObject({ ok: false, code: "already_sending" });
    expect(callsFor(row.id)).toHaveLength(1);
    expect(await retryDelivery(owner.id, row.id, deps)).toEqual({ ok: true, status: "accepted" });
    const [first, second] = callsFor(row.id);
    expect(second!.raw).toBe(first!.raw);
    expect(stub.emails.get(`delivery/${row.id}`)!.id).toBe((await only(made)).provider_id);
    expect(await only(made)).toMatchObject({ status: "accepted", attempts: 2 });
    expect(await actions(made)).toEqual(["delivery.requested", "delivery.unknown", "delivery.retried", "delivery.accepted"]);
    expect(await retryDelivery(owner.id, row.id, deps)).toMatchObject({ code: "DELIVERY_SETTLED" });
  });

  it("T93: a provider event settles an Unknown send without another email", async () => {
    const made = await approved("drop");
    await send(made);
    const row = await only(made);
    expect((await event("email.delivered", row)).status).toBe(200);
    expect(await only(made)).toMatchObject({ status: "delivered", provider_id: `late_${row.id}` });
    expect(await retryDelivery(owner.id, row.id, deps)).toMatchObject({ code: "DELIVERY_SETTLED" });
    expect(callsFor(row.id)).toHaveLength(1);
  });

  it("T94: a rejected retry stays Unknown; T58: after 23 hours only a written check can close it", async () => {
    const made = await approved("error");
    expect(await send(made)).toMatchObject({ status: "unknown" });
    const row = await only(made);
    const rejecting = { ...deps, provider: { ...deps.provider, send: async () => ({ outcome: "rejected" as const, code: "validation_error" }) } };
    expect(await retryDelivery(owner.id, row.id, rejecting)).toMatchObject({ status: "unknown" });
    expect((await resolve(row.id, "failed")).error!.message).toContain("TOO_SOON");
    await age(row.id);
    const before = stub.calls.length;
    expect(await retryDelivery(owner.id, row.id, deps)).toMatchObject({ code: "RETRY_CLOSED" });
    expect(stub.calls.length).toBe(before);
    expect(await send(made)).toMatchObject({ code: "already_sending" });
    expect((await resolve(row.id, "failed", "short")).error!.message).toContain("REASON_REQUIRED");
    expect((await resolve(row.id, "failed")).error).toBeNull();
    expect(await only(made)).toMatchObject({ status: "failed", resolved_by: owner.id });
    expect((await actions(made)).at(-1)).toBe("delivery.verified");
    expect(await rows(made)).toHaveLength(1);
  });

  it("T96: another provider works with the same delivery code", async () => {
    const sent: { message: EmailMessage; key: string }[] = [];
    const another: EmailProvider = { send: async (message, key) => (sent.push({ message, key }), { outcome: "accepted", id: "other-1" }), readEvent: () => null };
    const made = await approved();
    expect(await send(made, {}, { settings, provider: another })).toMatchObject({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.key).toBe(`delivery/${(await only(made)).id}`);
  });

  it("a withdrawn link is never sent again", async () => {
    const made = await approved("drop");
    await send(made);
    const row = await only(made);
    expect((await admin.rpc("revoke_client_link", { p_actor_id: owner.id, p_link_id: row.link_id })).error).toBeNull();
    expect(await retryDelivery(owner.id, row.id, deps)).toMatchObject({ code: "LINK_WITHDRAWN" });
    expect(callsFor(row.id)).toHaveLength(1);
  });
});

describe("T97, T98, T100: provider events", () => {
  it("refuses unsigned, wrongly signed and old requests, and changes nothing", async () => {
    const made = await approved();
    await send(made);
    const row = await only(made);
    const data = { email_id: row.provider_id, tags: { delivery_id: row.id } };
    const unsigned = signedEvent("email.delivered", data);
    const bad = [
      webhook(new Request("http://localhost/api/webhooks/resend", { method: "POST", body: unsigned.body })),
      post(signedEvent("email.delivered", data, { secret: "whsec_" + Buffer.from("someone else").toString("base64") })),
      post(signedEvent("email.delivered", data, { at: new Date(Date.now() - 3_600_000) })),
      post({ ...unsigned, body: unsigned.body.replace("delivered", "bounced") }),
    ];
    for (const response of await Promise.all(bad)) expect(response.status).toBe(401);
    expect((await only(made)).status).toBe("accepted");
  });

  it("applies each event once and never moves backwards", async () => {
    const made = await approved();
    await send(made);
    const row = await only(made);
    const delivered = signedEvent("email.delivered", { email_id: row.provider_id, tags: { delivery_id: row.id } });
    const twice = await Promise.all([post(delivered), post(delivered)]);
    expect((await Promise.all(twice.map((response) => response.text()))).sort()).toEqual(["applied", "duplicate"]);
    for (const type of ["email.sent", "email.delivery_delayed", "email.bounced"]) expect(await (await event(type, row)).text()).toBe("ignored");
    // An event naming this delivery but another email is not believed.
    expect(await (await post(signedEvent("email.complained", { email_id: "someone-elses", tags: { delivery_id: row.id } }))).text()).toBe("mismatch");
    expect((await only(made)).status).toBe("delivered");
    expect((await actions(made)).filter((action) => action === "delivery.delivered")).toHaveLength(1);
    expect(await (await event("email.complained", row)).text()).toBe("applied");
    expect((await only(made)).status).toBe("complained");
    expect(await (await post(signedEvent("email.delivered", { email_id: "nobody" }))).text()).toBe("unmatched");
  });

  it.each([["email.delivery_delayed", "delayed"], ["email.bounced", "bounced"], ["email.failed", "failed"], ["email.suppressed", "suppressed"]])(
    "shows %s truthfully, never as delivered", async (type, status) => {
      const made = await approved();
      await send(made);
      await event(type, await only(made));
      expect((await only(made)).status).toBe(status);
      expect(await actions(made)).not.toContain("delivery.delivered");
    });
});

describe("T07, T74: failures of logging and of the database", () => {
  async function breakAudit<T>(proposalId: string, action: string, work: () => Promise<T>) {
    const name = `t07_${randomUUID().slice(0, 8)}`;
    await withDatabase((db) => db.query(`create function public.${name}() returns trigger language plpgsql as $f$
      begin if new.proposal_id = '${proposalId}' and new.action = '${action}' then raise exception 'forced audit failure'; end if; return new; end $f$;
      create trigger ${name} before insert on public.audit_events for each row execute function public.${name}()`));
    try {
      return await work();
    } finally {
      await withDatabase((db) => db.query(`drop trigger ${name} on public.audit_events; drop function public.${name}()`));
    }
  }

  it("sends nothing when the request cannot be logged", async () => {
    const made = await approved();
    const before = stub.calls.length;
    expect(await breakAudit(made.proposalId, "delivery.requested", () => send(made))).toMatchObject({ ok: false });
    expect(stub.calls.length).toBe(before);
    expect(await rows(made)).toEqual([]);
    expect(await send(made)).toMatchObject({ ok: true });
  });

  it("when the result cannot be logged, says so, and a same-key retry recovers without a second email", async () => {
    const made = await approved();
    expect(await breakAudit(made.proposalId, "delivery.accepted", () => send(made))).toMatchObject({ ok: false, code: "unrecorded" });
    const row = await only(made);
    expect(row.status).toBe("sending");
    await withDatabase((db) => db.query("update public.deliveries set lease_until = now() - interval '1 second' where id = $1", [row.id]));
    expect(await retryDelivery(owner.id, row.id, deps)).toMatchObject({ ok: true });
    expect(callsFor(row.id)).toHaveLength(2);
    expect(stub.emails.get(`delivery/${row.id}`)!.id).toBe((await only(made)).provider_id);
  });

  it("says nothing was saved or sent when the database cannot be reached", async () => {
    const made = await approved();
    const event_ = signedEvent("email.delivered", { email_id: "x" });
    const before = stub.calls.length;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:9");
    try {
      await expect(send(made)).rejects.toThrow("Could not load the document");
      expect((await post(event_)).status).toBe(500);
      expect((await cron(new Request("http://localhost/api/cron/daily", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }))).status).toBe(500);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(stub.calls.length).toBe(before);
    expect(await rows(made)).toEqual([]);
  });
});

describe("T81: the daily task", () => {
  const run = (authorization?: string) => cron(new Request("http://localhost/api/cron/daily", { headers: authorization ? { authorization } : {} }));

  it("is refused without the secret, tidies interrupted work, and does nothing the second time", async () => {
    const made = await approved();
    await send(made, {}, { settings, provider: { send: async () => ({ outcome: "accepted", id: "never-recorded" }), readEvent: () => null } });
    const stuck = await approved("error");
    await send(stuck);
    const row = await only(stuck);
    await withDatabase((db) => db.query("update public.deliveries set status = 'sending', lease_until = now() - interval '1 second' where id = $1", [row.id]));
    for (const header of [undefined, "Bearer wrong", `Bearer ${process.env.CRON_SECRET}x`]) expect((await run(header)).status).toBe(401);
    expect((await only(stuck)).status).toBe("sending");
    expect((await run(`Bearer ${process.env.CRON_SECRET}`)).status).toBe(200);
    expect(await only(stuck)).toMatchObject({ status: "unknown", error_code: "interrupted" });
    const audit = (await actions(stuck)).length;
    expect((await run(`Bearer ${process.env.CRON_SECRET}`)).status).toBe(200);
    expect((await actions(stuck)).length).toBe(audit);
    expect((await only(made)).status).toBe("accepted");
  });
});

describe("who can do what with deliveries", () => {
  it("is limited to the owner, with the approver reading only", async () => {
    const made = await approved();
    expect(await send(made, { userId: other.id })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await send(made, { userId: approver.id })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await rows(made)).toEqual([]);
    await send(made);
    const row = await only(made);
    for (const [client, count] of [[owner.client, 1], [approver.client, 1], [other.client, 0]] as const) {
      expect((await client.from("deliveries").select("id").eq("proposal_id", made.proposalId)).data).toHaveLength(count);
    }
    expect((await newVisitor().from("deliveries").select("id")).error).not.toBeNull();
    for (const client of [owner.client, approver.client, newVisitor()]) {
      expect((await client.from("delivery_events").select("id")).error).not.toBeNull();
      expect((await client.from("deliveries").update({ status: "delivered" }).eq("id", row.id).select()).error).not.toBeNull();
      expect((await client.from("deliveries").insert({ ...row, id: randomUUID() })).error).not.toBeNull();
      for (const [name, args] of [
        ["claim_delivery_retry", { p_actor_id: owner.id, p_delivery_id: row.id, p_payload_hash: row.payload_hash }],
        ["finish_delivery", { p_delivery_id: row.id, p_attempt: 1, p_outcome: "failed", p_provider_id: null, p_error_code: null }],
        ["resolve_delivery", { p_actor_id: owner.id, p_delivery_id: row.id, p_outcome: "delivered", p_note: "I say so, honestly." }],
        ["record_delivery_event", { p_event_id: randomUUID(), p_type: "email.delivered", p_provider_id: row.provider_id, p_delivery_id: row.id, p_occurred_at: new Date().toISOString() }],
        ["run_maintenance", {}],
      ] as const) {
        expect((await client.rpc(name, args)).error?.code, name).toMatch(/^(42501|PGRST202)$/);
      }
    }
    expect(await retryDelivery(other.id, row.id, deps)).toMatchObject({ code: "NOT_FOUND" });
    expect((await resolve(row.id, "delivered", "I checked it myself.", other.id)).error!.message).toContain("NOT_FOUND");
    expect((await resolve(row.id, "delivered", "I checked it myself.", approver.id)).error!.message).toContain("NOT_FOUND");
    expect((await only(made)).status).toBe("accepted");
    // Permanent, even with the server key.
    expect((await admin.from("deliveries").delete().eq("id", row.id)).error).not.toBeNull();
    await expect(withDatabase((db) => db.query("update public.deliveries set recipient = 'x@y.zz' where id = $1", [row.id]))).rejects.toThrow("HISTORY_IS_PERMANENT");
    await expect(withDatabase((db) => db.query("delete from public.delivery_events"))).rejects.toThrow();
  });

  it("limits how many emails can be sent", async () => {
    const first = await approved();
    await send(first);
    const next = await approved();
    await withDatabase((db) => db.query("update public.deliveries set attempts = 10 where id = (select id from public.deliveries where proposal_id = $1)", [first.proposalId]));
    try {
      const before = stub.calls.length;
      expect(await send(next)).toMatchObject({ ok: false, code: "LIMIT_SEND_HOURLY" });
      expect(stub.calls.length).toBe(before);
    } finally {
      await withDatabase((db) => db.query("update public.deliveries set attempts = 1 where proposal_id = $1", [first.proposalId]));
    }
    // The team's daily limit, inside a transaction that is rolled back so no other test meets it.
    await withDatabase(async (db) => {
      await db.query("begin");
      await db.query("update public.deliveries set attempts = 90, created_by = created_by, last_attempt_at = now() - interval '2 hours' where proposal_id = $1", [first.proposalId]);
      await expect(db.query("select private.check_send_limits($1)", [other.id])).rejects.toThrow("LIMIT_SEND_DAILY");
      await db.query("rollback");
    });
  });
});

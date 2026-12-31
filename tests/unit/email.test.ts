import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { encodedSize, MAX_ENCODED_BYTES } from "@/lib/email/delivery";
import { bodyTemplate, fillBody, subjectFor } from "@/lib/email/message";
import type { EmailMessage } from "@/lib/email/provider";
import { resendAddress, resendProvider } from "@/lib/email/resend";
import { emailSettings, replyAddress } from "@/lib/email/settings";
import { signedEvent, webhookSecret } from "../fixtures/webhook";
import { startResendStub } from "../resend-stub";

vi.spyOn(console, "error").mockImplementation(() => undefined);
const good = { RESEND_API_KEY: "re_abc123", EMAIL_FROM: "Koya Proposal App <proposals@mail.reretooki.com>", EMAIL_DOMAIN_VERIFIED: "true", APP_URL: "https://app.example.com/x" };

describe("email settings", () => {
  it("accepts complete settings and keeps only the site's address", () => {
    expect(emailSettings(good)).toMatchObject({ appOrigin: "https://app.example.com", from: good.EMAIL_FROM });
  });
  it.each([
    ["EMAIL_FROM", "proposals@reretooki.com"],
    ["EMAIL_FROM", "proposals@mail.reretooki.com.evil.test"],
    ["EMAIL_FROM", "A <a@mail.reretooki.com>\r\nBcc: x@y.z"],
    ["EMAIL_DOMAIN_VERIFIED", "false"],
    ["RESEND_API_KEY", ""],
    ["APP_URL", "http://app.example.com"],
  ])("refuses %s = %j, naming the setting and not the value", (name, value) => {
    expect(emailSettings({ ...good, [name]: value })).toEqual({ missing: [name] });
  });
  it("never offers a made-up test address for replies", () => {
    for (const made of ["seller@example.com", "a@sub.example.org", "a@app.test", "a@x.invalid", "a@localhost"]) {
      expect(replyAddress(made)).toBeNull();
      expect(replyAddress(made, "owner@real-mail.com")).toBe("owner@real-mail.com");
    }
    expect(replyAddress("seller@koya-talent.com", "owner@real-mail.com")).toBe("seller@koya-talent.com");
    expect(replyAddress(undefined)).toBeNull();
    expect(emailSettings({ ...good, EMAIL_REPLY_TO: "not an address" })).toEqual({ missing: ["EMAIL_REPLY_TO"] });
  });
  it("sends to Resend or to a pretend server on this computer, nowhere else", () => {
    expect(resendAddress(undefined)).toBe("https://api.resend.com");
    expect(resendAddress("https://evil.example")).toBe("https://api.resend.com");
    expect(resendAddress("http://127.0.0.1.evil.example:80")).toBe("https://api.resend.com");
    expect(resendAddress("http://127.0.0.1:3103")).toBe("http://127.0.0.1:3103");
  });
});

describe("the client email", () => {
  it("uses the wording of the supplied template", () => {
    const supplied = readFileSync("assets/client-email-template.md", "utf8").replace(/\r/g, "");
    const text = fillBody(bodyTemplate("Amara", "Sam", false), "https://x.test/d/#t").text;
    for (const paragraph of text.split("\n\n").slice(1, 5)) {
      expect(supplied).toContain(paragraph.replace("https://x.test/d/#t", "{{proposal_link}}"));
    }
    expect(subjectFor("Harbour Ltd")).toBe("Proposal for Harbour Ltd");
    expect(text.startsWith("Hi Amara,")).toBe(true);
    expect(text.endsWith("Sam\n\nKoya Talent")).toBe(true);
  });
  it("cannot be bent by what is typed into a name", () => {
    const { text, html } = fillBody(bodyTemplate("<img src=x> {link}", "Sam", true), "https://x.test/d/#t");
    expect(text.match(/https:\/\/x\.test/g)).toHaveLength(1);
    expect(html).not.toContain("<img");
    expect(html).toContain('<a href="https://x.test/d/#t">');
    expect(subjectFor("A\r\nBcc: x@y.z")).toBe("Proposal for A Bcc: x@y.z");
  });
  it("counts the attachment as it is encoded (T91)", () => {
    expect(encodedSize(3)).toBe(4);
    expect(encodedSize(31 * 1024 * 1024)).toBeGreaterThan(MAX_ENCODED_BYTES);
    expect(encodedSize(4 * 1024 * 1024)).toBeLessThan(MAX_ENCODED_BYTES);
  });
});

describe("the Resend adapter (pretend server)", () => {
  let stub: Awaited<ReturnType<typeof startResendStub>>;
  beforeAll(async () => { stub = await startResendStub(0); });
  afterAll(async () => { await stub.close(); });
  const provider = () => resendProvider({ apiKey: "re_made_up", webhookSecret, baseURL: stub.url });
  const message = (subject: string): EmailMessage => ({
    from: good.EMAIL_FROM, to: "amara@example.com", replyTo: "seller@example.com", subject, text: "t", html: "<p>t</p>",
    attachment: { filename: "a.pdf", bytes: new TextEncoder().encode("%PDF-1.7") }, deliveryId: "0b8f0f0e-1d1d-4c4c-9a9a-222222222222",
  });

  it("passes the key, tag and attachment on", async () => {
    expect(await provider().send(message("ok"), "delivery/1")).toMatchObject({ outcome: "accepted" });
    const call = stub.calls.at(-1)!;
    expect(call.key).toBe("delivery/1");
    expect(call.body).toMatchObject({ to: ["amara@example.com"], reply_to: "seller@example.com", tags: [{ name: "delivery_id", value: message("").deliveryId }] });
    expect(Buffer.from(call.body.attachments![0]!.content, "base64").toString()).toBe("%PDF-1.7");
  });
  it.each([["reject", "rejected", "validation_error"], ["quota", "rejected", "daily_quota_exceeded"], ["error", "unknown", "application_error"], ["drop", "unknown", "application_error"]])(
    "reports %s as %s", async (marker, outcome, code) => {
      const sent = await provider().send(message(`[[mail:${marker}]]`), `delivery/${marker}`);
      expect(sent.outcome).toBe(outcome);
      // A lost reply has no name of its own in every library version.
      if (marker !== "drop") expect(sent).toMatchObject({ code });
    });
  it("treats a reused key with other content as not settled", async () => {
    await provider().send(message("first"), "delivery/same");
    expect(await provider().send(message("second"), "delivery/same")).toEqual({ outcome: "unknown", code: "invalid_idempotent_request" });
  });
  it("T97: reads only correctly signed, recent events", () => {
    const read = (event: ReturnType<typeof signedEvent>, body = event.body) => provider().readEvent(body, new Headers(event.headers));
    const event = signedEvent("email.delivered", { email_id: "abc", tags: { delivery_id: message("").deliveryId } });
    expect(read(event)).toMatchObject({ type: "email.delivered", providerId: "abc", deliveryId: message("").deliveryId });
    expect(read(event, event.body.replace("delivered", "bounced"))).toBeNull();
    expect(read(signedEvent("email.delivered", { email_id: "abc" }, { secret: "whsec_" + Buffer.from("another").toString("base64") }))).toBeNull();
    expect(read(signedEvent("email.delivered", { email_id: "abc" }, { at: new Date(Date.now() - 3_600_000) }))).toBeNull();
    expect(provider().readEvent(event.body, new Headers())).toBeNull();
  });
});

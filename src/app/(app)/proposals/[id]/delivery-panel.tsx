"use client";

import { useState } from "react";
import { formatDateTime } from "@/lib/format";
import type { Preview } from "@/lib/email/delivery";
import { emailSuggestion } from "@/lib/email/typos";
import { ConfirmDialog, Facts } from "../../confirm-dialog";
import { recordCheck, retrySend, sendToClient } from "./delivery-actions";
import { button, panel, primary, Problem, useAction } from "./approval-panels";

export type Delivery = {
  id: string; version: number; recipient: string; status: string; attached: boolean; attempts: number; sha256: string;
  reason: string | null; reference: string | null; lastAttempt: string; statusAt: string; note: string | null;
  /** Unknown, and still inside the time the provider remembers the key. */
  canRetry: boolean;
  /** Unknown for so long that only a person can settle it. */
  retryClosed: boolean;
};

const statusText: Record<string, string> = {
  sending: "Sending", accepted: "Accepted by Resend. Delivery is not yet confirmed", delayed: "Delayed: Resend is still trying",
  delivered: "Delivered to the recipient's mail server", bounced: "Bounced: it was not delivered", complained: "Delivered, then reported as spam",
  suppressed: "Not sent: Resend has blocked this address after an earlier bounce or complaint", failed: "Not sent",
  unknown: "Unknown: we could not confirm whether it was sent",
};
const size = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

type Props = {
  deliveries: Delivery[];
  /** Null unless the current version is approved, has its PDF, and nothing for it is live. */
  send: { exportId: string; preview: Preview; localLink: boolean } | null;
  /** True when the approved version could be sent but email is not set up. */
  unavailable: boolean;
  isOwner: boolean;
};

export function DeliveryPanel({ deliveries, send, unavailable, isOwner }: Props) {
  const { run, message, busy } = useAction();
  const [checked, setChecked] = useState(false);
  const [linkOnly, setLinkOnly] = useState(false);
  const [asking, setAsking] = useState(false);
  if (!send && !unavailable && deliveries.length === 0) return null;
  const attach = Boolean(send?.preview.attachment.fits) && !linkOnly;
  const suggestion = send && emailSuggestion(send.preview.to);
  // A suggestion only. The address is part of the approved version, so changing it needs a new approval.
  const typo = suggestion && (
    <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-amber-950 wrap-anywhere">
      Is this address right? It may be meant as {suggestion}. Nothing is changed for you. To change it, edit the call details, then get the new version approved.
    </p>
  );
  return (
    <section aria-labelledby="delivery-heading" className={panel}>
      <h2 id="delivery-heading" className="text-lg font-semibold">Email to the client</h2>
      {unavailable && <p className="mt-1">Email is not set up, so this proposal is not emailed. Download the PDF or create a client link instead.</p>}
      {send && (
        <div className="mt-3">
          <p className="text-sm text-stone-600">Check the recipient, the wording and the attachment. Sending cannot be undone.</p>
          <dl aria-label="Email preview" className="mt-2 grid gap-x-3 gap-y-1 sm:grid-cols-[7rem_1fr]">
            <dt className="font-medium">To</dt><dd className="wrap-anywhere">{send.preview.to}</dd>
            <dt className="font-medium">From</dt><dd className="wrap-anywhere">{send.preview.from}</dd>
            {send.preview.replyTo && <><dt className="font-medium">Replies to</dt><dd className="wrap-anywhere">{send.preview.replyTo}</dd></>}
            <dt className="font-medium">Subject</dt><dd className="wrap-anywhere">{send.preview.subject}</dd>
            <dt className="font-medium">Message</dt><dd className="rounded-md border border-stone-200 bg-stone-50 p-3 whitespace-pre-wrap wrap-anywhere">{send.preview.body}</dd>
            <dt className="font-medium">Attachment</dt>
            <dd className="wrap-anywhere">
              {attach ? `${send.preview.attachment.filename} (${size(send.preview.attachment.bytes)})` : "None. The client gets the link only."}
              <span className="block text-xs text-stone-600">Approved PDF fingerprint (SHA-256): {send.preview.attachment.sha256}</span>
            </dd>
          </dl>
          {typo && <div className="mt-2">{typo}</div>}
          {!send.preview.attachment.fits && <p className="mt-2 text-amber-900">The PDF is too large to attach, so only the link can be sent.</p>}
          {send.localLink && <p className="mt-2 text-amber-900">This copy of the app runs on your computer, so the link in the email opens only here.</p>}
          {message && send.preview.attachment.fits && message.includes("over the limit") && (
            <label className="mt-2 flex gap-2"><input type="checkbox" className="mt-1" checked={linkOnly} onChange={(event) => setLinkOnly(event.target.checked)} />Send the link without the attachment</label>
          )}
          {!send.preview.replyTo && <p className="mt-2 text-amber-900">Replies would go to an address that cannot receive them, so this cannot be sent until EMAIL_REPLY_TO is set.</p>}
          <label className="mt-3 flex gap-2">
            <input type="checkbox" className="mt-1" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} />
            <span>I have checked the recipient and the attachment</span>
          </label>
          <button type="button" className={`${primary} mt-3`} disabled={busy || !checked || !send.preview.replyTo}
            onClick={() => setAsking(true)}>
            {busy ? "Sending…" : "Send to client"}
          </button>
          {asking && (
            <ConfirmDialog title="Send this email to the client?" confirm="Confirm and Send" working="Sending…" busy={busy} onCancel={() => setAsking(false)}
              onConfirm={() => run(async () => {
                try {
                  return await sendToClient({ exportId: send.exportId, recipient: send.preview.to, attach });
                } finally {
                  setAsking(false);
                }
              })}>
              <p className="font-medium">An email cannot be recalled after it is sent.</p>
              <Facts rows={[
                ["To", send.preview.to], ["Client", send.preview.clientName], ["Company", send.preview.companyName],
                ["Version", `${send.preview.version}, approved`], ["Subject", send.preview.subject],
                ["Attachment", attach ? send.preview.attachment.filename : "None. The client gets the link only."],
              ]} />
              {typo}
            </ConfirmDialog>
          )}
        </div>
      )}
      <Problem text={message} />
      {deliveries.length > 0 && (
        <ul className="mt-3 divide-y divide-stone-100">
          {deliveries.map((delivery) => (
            <li key={delivery.id} aria-label={`Delivery of version ${delivery.version} to ${delivery.recipient}`} className="py-3">
              <p className="font-medium">{statusText[delivery.status] ?? delivery.status}</p>
              <p className="text-sm wrap-anywhere">Version {delivery.version} to {delivery.recipient}{delivery.attached ? ", with the PDF" : ", link only"}</p>
              <p className="text-sm text-stone-600">Last attempt {formatDateTime(delivery.lastAttempt)}{delivery.attempts > 1 && ` (attempt ${delivery.attempts})`}. Status updated {formatDateTime(delivery.statusAt)}.</p>
              {delivery.reference && <p className="text-xs text-stone-600 wrap-anywhere">Resend reference: {delivery.reference}</p>}
              {delivery.reason && <p className="text-sm text-red-800">{delivery.reason}</p>}
              {delivery.note && <p className="text-sm wrap-anywhere">Checked by hand: {delivery.note}</p>}
              {delivery.status === "unknown" && (
                <p className="mt-1 text-sm">{delivery.retryClosed
                  ? "Too long has passed to retry safely. Look up this email in your Resend dashboard and record what you find."
                  : "Retrying uses the same key and the same email, so Resend will not send it twice."}</p>
              )}
              {isOwner && delivery.canRetry && <button type="button" className={`${button} mt-2`} disabled={busy} onClick={() => run(() => retrySend(delivery.id))}>Retry safely</button>}
              {isOwner && ["unknown", "accepted", "delayed"].includes(delivery.status) && <CheckForm delivery={delivery} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Records what a person saw in the provider's own records. */
function CheckForm({ delivery }: { delivery: Delivery }) {
  const { run, message, busy } = useAction();
  const [outcome, setOutcome] = useState("delivered");
  const [note, setNote] = useState("");
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-sm underline">Record what you checked in Resend</summary>
      <form className="mt-2 space-y-2" onSubmit={(event) => { event.preventDefault(); run(() => recordCheck({ deliveryId: delivery.id, outcome, note })); }}>
        <label className="block text-sm font-medium">What Resend shows
          <select value={outcome} onChange={(event) => setOutcome(event.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 font-normal">
            <option value="delivered">Delivered</option>
            <option value="bounced">Bounced</option>
            {delivery.status === "unknown" && <option value="accepted">Sent, delivery not yet shown</option>}
            {delivery.status === "unknown" && delivery.retryClosed && <option value="failed">No such email: it was never sent</option>}
          </select>
        </label>
        <label className="block text-sm font-medium">What you saw
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={500} className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 font-normal" />
        </label>
        <button className={button} disabled={busy || note.trim().length < 10}>Save what you checked</button>
      </form>
      <Problem text={message} />
    </details>
  );
}

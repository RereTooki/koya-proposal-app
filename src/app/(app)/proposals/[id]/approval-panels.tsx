"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import { createClientLink, createDocument, decideApproval, revokeClientLink, submitForApproval, type ActionResult } from "./approval-actions";

export const button = "rounded-md border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100 disabled:opacity-50";
export const primary = "rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900 disabled:opacity-50";
export const panel = "rounded-md border border-stone-200 bg-white p-5 sm:p-6";

/** One action at a time. The page is read again afterwards, whatever happened. */
export function useAction() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, start] = useTransition();
  function run(work: () => Promise<ActionResult>, done?: (result: ActionResult & { ok: true }) => void) {
    if (busy) return;
    setMessage(null);
    start(async () => {
      try {
        const result = await work();
        if (!result.ok) setMessage(result.message);
        else done?.(result);
      } catch {
        setMessage("We could not confirm that this was done. Reload the page to see what was saved.");
      }
      router.refresh();
    });
  }
  return { run, message, busy };
}

export const Problem = ({ text }: { text: string | null }) => text && <p role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-2 text-red-900">{text}</p>;

type SubmitProps = { proposalId: string; versionId: string; terms: { id: string; label: string }[] };
export function SubmitPanel({ proposalId, versionId, terms }: SubmitProps) {
  const { run, message, busy } = useAction();
  const [ticked, setTicked] = useState<string[]>([]);
  return (
    <section aria-labelledby="submit-heading" className={panel}>
      <h2 id="submit-heading" className="text-lg font-semibold">Submit for approval</h2>
      <p className="mt-1 text-sm text-stone-600">Read the whole proposal, its sources and any statements first. Then confirm each commercial term.</p>
      <fieldset className="mt-3 space-y-2">
        <legend className="sr-only">Commercial terms</legend>
        {terms.map((term) => (
          <label key={term.id} className="flex gap-2">
            <input type="checkbox" className="mt-1" checked={ticked.includes(term.id)} disabled={busy}
              onChange={(event) => setTicked((list) => (event.target.checked ? [...list, term.id] : list.filter((id) => id !== term.id)))} />
            <span className="wrap-anywhere">I have checked {term.label}</span>
          </label>
        ))}
      </fieldset>
      <button type="button" className={`${primary} mt-3`} disabled={busy || ticked.length !== terms.length}
        onClick={() => run(() => submitForApproval({ proposalId, versionId, confirmed: ticked }))}>Submit for approval</button>
      <Problem text={message} />
    </section>
  );
}

type DecideProps = { requestId: string; versionId: string; contentHash: string; version: number };
export function DecisionPanel({ requestId, versionId, contentHash, version }: DecideProps) {
  const { run, message, busy } = useAction();
  const [comment, setComment] = useState("");
  const decide = (decision: "approved" | "rejected") => run(() => decideApproval({ requestId, versionId, contentHash, decision, comment }));
  return (
    <section aria-labelledby="decision-heading" className={panel}>
      <h2 id="decision-heading" className="text-lg font-semibold">Your decision on version {version}</h2>
      <p className="mt-1 text-sm text-stone-600">This applies to exactly the text shown here. Any later change needs a new approval.</p>
      <label className="mt-3 block text-sm font-medium">
        Comment (required to reject)
        <textarea className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 font-normal" rows={3} maxLength={2000}
          value={comment} disabled={busy} onChange={(event) => setComment(event.target.value)} />
      </label>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" className={primary} disabled={busy} onClick={() => decide("approved")}>Approve version {version}</button>
        <button type="button" className={button} disabled={busy || !comment.trim()} onClick={() => decide("rejected")}>Reject</button>
      </div>
      <Problem text={message} />
    </section>
  );
}

export type DocumentItem = {
  id: string; versionId: string; status: "generating" | "ready" | "failed"; version: number;
  links: { id: string; createdAt: string; expiresAt: string; state: "active" | "expired" | "revoked" }[];
};
type DocumentsProps = {
  proposalId: string; documents: DocumentItem[];
  /** The approved version that has no finished PDF yet, if it is the one on screen. */
  approved: { versionId: string; version: number } | null;
  /** Owners manage client links. Approvers only download. */
  isOwner: boolean; currentApprovedVersion: number | null;
};

export function DocumentsPanel({ proposalId, documents, approved, isOwner, currentApprovedVersion }: DocumentsProps) {
  const { run, message, busy } = useAction();
  const [link, setLink] = useState<string | null>(null);
  const existing = approved && documents.find((item) => item.versionId === approved.versionId);
  if (!approved && documents.length === 0) return null;
  return (
    <section aria-labelledby="documents-heading" className={panel}>
      <h2 id="documents-heading" className="text-lg font-semibold">Approved document</h2>
      <p className="mt-1 text-sm text-stone-600">Making a PDF or a link sends nothing. Email is sent only when you choose to.</p>
      {approved && existing?.status !== "ready" && (
        <div className="mt-3">
          {existing?.status === "failed" && <p className="mb-2 text-red-800">The last attempt to make the PDF failed. The approval is kept.</p>}
          <button type="button" className={primary} disabled={busy} onClick={() => run(() => createDocument(approved.versionId))}>
            {busy ? "Making the PDF…" : existing ? "Try again" : `Create the final PDF of version ${approved.version}`}
          </button>
        </div>
      )}
      <ul className="mt-3 divide-y divide-stone-100">
        {documents.filter((item) => item.status === "ready").map((item) => (
          <li key={item.id} aria-label={`Version ${item.version} document`} className="py-3">
            <p className="font-medium">Version {item.version}{item.version !== currentApprovedVersion && " (approved earlier; the proposal has changed since)"}</p>
            <div className="mt-2 flex flex-wrap gap-3">
              <a href={`/proposals/${proposalId}/documents/${item.id}`} className={button}>Download PDF</a>
              {isOwner && item.version === currentApprovedVersion && (
                <button type="button" className={button} disabled={busy}
                  onClick={() => run(() => createClientLink(item.id), ({ path }) => setLink(`${window.location.origin}${path}`))}>Create client link</button>
              )}
            </div>
            {isOwner && item.links.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {item.links.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center gap-3">
                    <span>Link made {formatDateTime(entry.createdAt)}: {entry.state === "active" ? `works until ${formatDateTime(entry.expiresAt)}` : entry.state}</span>
                    {entry.state === "active" && (
                      <button type="button" className="underline disabled:opacity-50" disabled={busy}
                        onClick={() => run(() => revokeClientLink(entry.id), () => setLink(null))}>Withdraw</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {link && (
        <div className="mt-3 rounded-md border border-teal-300 bg-teal-50 px-4 py-3">
          <label className="block text-sm font-medium">Client link. Copy it now: it is not shown again.
            <input readOnly value={link} onFocus={(event) => event.target.select()} className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 font-normal" />
          </label>
        </div>
      )}
      <Problem text={message} />
    </section>
  );
}

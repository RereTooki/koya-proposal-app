"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import type { Summary } from "@/lib/checks/summary";
import { reasonProblem } from "@/lib/intake/reasons";
import { ConfirmDialog, FactList, Facts } from "../../confirm-dialog";
import { createClientLink, createDocument, decideApproval, revokeClientLink, submitForApproval, withdrawApproval, type ActionResult } from "./approval-actions";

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

/** Runs the work, then closes the dialog whatever happened, so that the answer on the page can be read. */
const closing = (work: () => Promise<ActionResult>, close: () => void) => async () => {
  try {
    return await work();
  } finally {
    close();
  }
};

/** What is being submitted or decided, in full, from the saved version. */
function SummaryFacts({ summary, scope = false }: { summary: Summary; scope?: boolean }) {
  return (
    <>
      <Facts rows={[
        ["Client", summary.client], ["Company", summary.company], ["Version", String(summary.version)], ["Price", summary.price], ["Timeline", summary.timeline],
        ...(scope ? [["Scope", summary.scope] as [string, string]] : []),
      ]} />
      <FactList title="Unusual details and their explanations" items={summary.warnings} none="None were found." />
      <FactList title="Disagreements with files and how they were settled" items={summary.conflicts} none="None were found by the checks." />
      <FactList title="Unusual commitments in the text" items={summary.statements} none="None were flagged and dismissed." />
      <FactList title="Supporting files compared with the form" items={summary.files} none="No supporting files." />
    </>
  );
}

type SubmitProps = {
  proposalId: string; versionId: string; contentHash: string; filesHash: string; terms: { id: string; label: string }[];
  /** Every attached file, and whether the app could read it. */
  files: { id: string; filename: string; status: string }[]; summary: Summary;
};
export function SubmitPanel({ proposalId, versionId, contentHash, filesHash, terms, files, summary }: SubmitProps) {
  const { run, message, busy } = useAction();
  const [ticked, setTicked] = useState<string[]>([]);
  const [compared, setCompared] = useState(false);
  const [asking, setAsking] = useState(false);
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
        {files.length > 0 && (
          <div>
            <label className="flex gap-2">
              <input type="checkbox" className="mt-1" checked={compared} disabled={busy} onChange={(event) => setCompared(event.target.checked)} />
              <span>I have opened the supporting files and compared them with the form</span>
            </label>
            <ul className="mt-1 list-disc pl-10 text-sm wrap-anywhere">
              {files.map((file) => <li key={file.id}>{file.filename}{file.status !== "ready" && <strong> (the app could not read this one, so nothing in it was checked for you)</strong>}</li>)}
            </ul>
          </div>
        )}
      </fieldset>
      <button type="button" className={`${primary} mt-3`} disabled={busy || ticked.length !== terms.length || (files.length > 0 && !compared)}
        onClick={() => setAsking(true)}>Submit for approval</button>
      {asking && (
        <ConfirmDialog title={`Submit version ${summary.version} for approval?`} confirm="Confirm submission" working="Checking and submitting…" busy={busy} onCancel={() => setAsking(false)}
          onConfirm={() => run(closing(() => submitForApproval({ proposalId, versionId, contentHash, filesHash, confirmed: ticked, filesCompared: compared }), () => setAsking(false)))}>
          <p>An approver will read exactly this version. Changing the proposal later withdraws the submission.</p>
          <SummaryFacts summary={summary} />
        </ConfirmDialog>
      )}
      <Problem text={message} />
    </section>
  );
}

type DecideProps = { requestId: string; versionId: string; contentHash: string; summary: Summary };
export function DecisionPanel({ requestId, versionId, contentHash, summary }: DecideProps) {
  const { version } = summary;
  const { run, message, busy } = useAction();
  const [comment, setComment] = useState("");
  const [asking, setAsking] = useState<"approved" | "rejected" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const decide = (decision: "approved" | "rejected") => run(closing(() => decideApproval({ requestId, versionId, contentHash, decision, comment }), () => setAsking(null)));
  function askToReject() {
    const found = reasonProblem(comment, "rejection");
    setProblem(found);
    if (!found) setAsking("rejected");
  }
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
        <button type="button" className={primary} disabled={busy} onClick={() => { setProblem(null); setAsking("approved"); }}>Approve version {version}</button>
        <button type="button" className={button} disabled={busy || !comment.trim()} onClick={askToReject}>Reject</button>
      </div>
      {asking === "approved" && (
        <ConfirmDialog title={`Approve version ${version}?`} confirm="Confirm Approval" working="Approving…" busy={busy} onCancel={() => setAsking(null)} onConfirm={() => decide("approved")}>
          <p>After approval, the owner can make the final PDF, create a client link and email the client.</p>
          <SummaryFacts summary={summary} scope />
          {comment.trim() && <Facts rows={[["Your comment", comment]]} />}
        </ConfirmDialog>
      )}
      {asking === "rejected" && (
        <ConfirmDialog title={`Reject version ${version}?`} confirm="Confirm Rejection" working="Rejecting…" busy={busy} onCancel={() => setAsking(null)} onConfirm={() => decide("rejected")}>
          <p>This decision is permanent. The owner must save and submit a new version.</p>
          <Facts rows={[["Client", summary.client], ["Company", summary.company], ["Version", String(version)], ["Your comment", comment]]} />
        </ConfirmDialog>
      )}
      <Problem text={problem ?? message} />
    </section>
  );
}

type WithdrawProps = {
  requestId: string; versionId: string; contentHash: string; version: number; client: string; company: string;
  /** True when an email of this version was accepted, is being sent, or has an unknown outcome. */
  emailed: boolean;
};
/** For an approver, while nothing has been emailed. The database makes the final check. */
export function WithdrawPanel({ requestId, versionId, contentHash, version, client, company, emailed }: WithdrawProps) {
  const { run, message, busy } = useAction();
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  function ask() {
    const found = reasonProblem(reason, "withdrawal");
    setProblem(found);
    if (!found) setAsking(true);
  }
  return (
    <section aria-labelledby="withdraw-heading" className={panel}>
      <h2 id="withdraw-heading" className="text-lg font-semibold">Withdraw this approval</h2>
      {emailed ? <p className="mt-1">This version has been emailed, or may have been. An email cannot be recalled, so the approval cannot be withdrawn. Contact the client if something is wrong.</p> : (
        <>
          <p className="mt-1 text-sm text-stone-600">Use this if version {version} was approved by mistake and has not been emailed. It stops the PDF, email and client links of this version. The proposal then needs a new approval.</p>
          <label className="mt-3 block text-sm font-medium">
            Reason (required)
            <textarea className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 font-normal" rows={2} maxLength={1000}
              value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
          </label>
          <button type="button" className={`${button} mt-3`} disabled={busy || !reason.trim()} onClick={ask}>Withdraw approval</button>
        </>
      )}
      {asking && (
        <ConfirmDialog title={`Withdraw the approval of version ${version}?`} confirm="Confirm Withdrawal" working="Withdrawing…" busy={busy} onCancel={() => setAsking(false)}
          onConfirm={() => run(closing(() => withdrawApproval({ requestId, versionId, contentHash, reason }), () => setAsking(false)))}>
          <p>Active client links stop working at once. A copy that someone already opened or downloaded cannot be taken back. The approval and its withdrawal both stay in the history.</p>
          <Facts rows={[["Client", client], ["Company", company], ["Version", String(version)], ["Reason", reason]]} />
        </ConfirmDialog>
      )}
      <Problem text={problem ?? message} />
    </section>
  );
}

const LINK_DAYS = 30;

export type DocumentItem = {
  id: string; versionId: string; status: "generating" | "ready" | "failed"; version: number;
  links: { id: string; createdAt: string; expiresAt: string; state: "active" | "expired" | "revoked" }[];
};
type DocumentsProps = {
  proposalId: string; documents: DocumentItem[];
  /** The approved version that has no finished PDF yet, if it is the one on screen. */
  approved: { versionId: string; version: number } | null;
  /** Owners manage client links. Approvers only download. */
  isOwner: boolean; currentApprovedVersion: number | null; client: string; company: string;
};

export function DocumentsPanel({ proposalId, documents, approved, isOwner, currentApprovedVersion, client, company }: DocumentsProps) {
  const { run, message, busy } = useAction();
  const [link, setLink] = useState<string | null>(null);
  /** The document a link is about to be made for, and when that link would end. */
  const [asking, setAsking] = useState<{ id: string; version: number; expires: string } | null>(null);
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
                  onClick={() => setAsking({ id: item.id, version: item.version, expires: new Date(Date.now() + LINK_DAYS * 86_400_000).toISOString() })}>Create client link</button>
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
      {asking && (
        <ConfirmDialog title="Create a client link?" confirm="Create link" working="Creating…" busy={busy} onCancel={() => setAsking(null)}
          onConfirm={() => run(closing(() => createClientLink(asking.id), () => setAsking(null)), ({ path }) => setLink(`${window.location.origin}${path}`))}>
          <Facts rows={[
            ["Client", `${client}, ${company}`], ["Approved version", String(asking.version)], ["Works until", `About ${formatDateTime(asking.expires)} (${LINK_DAYS} days)`],
            ["Withdrawal", "You can withdraw it at any time on this page. A copy that was already opened or downloaded cannot be taken back."],
          ]} />
          <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-amber-950">Anyone who has the link can open the proposal, without signing in, until it expires or is withdrawn. Share it only with the client.</p>
        </ConfirmDialog>
      )}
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

"use client";

import { useState } from "react";
import type { Term } from "@/lib/generation/sections";
import { FailureBox } from "./failure-box";
import { primary, secondary, useGeneration } from "./generate-panel";
import { dismissFlag, refreshChecks, setTermConfirmed } from "./review-actions";
import { useReview } from "./use-review";

type Ids = { userId: string; proposalId: string };

/** Confirms exactly the value on screen, or withdraws that. */
export function ConfirmTerm({ userId, proposalId, term, name }: Ids & { term: Term; name: string }) {
  const { version, underReview, working, editing } = useGeneration();
  const { send, failure, busy } = useReview();
  const confirmed = term.status === "confirmed";
  const change = () => send(() => setTermConfirmed({ userId, proposalId, expectedVersion: version, term: { id: term.id, value: term.value }, confirmed: !confirmed }));
  return (
    <div>
      <button type="button" className={confirmed ? secondary : primary} disabled={busy || working || editing !== null} onClick={change}>
        {busy ? "Saving…" : confirmed ? `Withdraw ${name} confirmation` : `Confirm this ${name}`}
      </button>
      {underReview && <p className="mt-1 text-sm text-amber-900">This creates a new version that needs its own approval.</p>}
      <FailureBox failure={failure} />
    </div>
  );
}

/** Closes one flag. The approver sees the reason. */
const wordings = {
  statement: { open: "Dismiss with a reason", aim: "Dismiss", question: "Why is this statement correct and allowed?", save: "Save reason and dismiss" },
  conflict: { open: "Keep the form value and explain", aim: "Keep the form value for", question: "Which source should be followed, and why? If the file is right, correct the form instead.", save: "Save and keep the form value" },
  contradiction: { open: "Both are right: explain", aim: "Explain the difference for", question: "Why can both of these be true? If one of them is wrong, correct the form instead.", save: "Save explanation" },
  warning: { open: "Explain this", aim: "Explain", question: "Why is this value correct?", save: "Save explanation" },
};

export function DismissFlag({ userId, proposalId, flagId, text, about = "statement" }: Ids & { flagId: string; text: string; about?: keyof typeof wordings }) {
  const { version, working, editing } = useGeneration();
  const { send, failure, busy } = useReview();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const field = `reason-${flagId}`;
  const words = wordings[about];
  if (!open) {
    return <button type="button" className="ml-1 underline disabled:opacity-60" disabled={working || editing !== null} aria-label={about === "statement" ? `Dismiss “${text}” with a reason` : `${words.open}: ${text}`} onClick={() => setOpen(true)}>{words.open}</button>;
  }
  return (
    <form className="mt-2" aria-label={`${words.aim} “${text}”`} onSubmit={(event) => {
      event.preventDefault();
      send(() => dismissFlag({ userId, proposalId, expectedVersion: version, flagId, reason }));
    }}>
      <label htmlFor={field} className="block font-medium">{words.question}</label>
      <p id={`${field}-hint`}>The approver will read this. It is kept with the version and cannot be edited later.</p>
      <textarea id={field} rows={3} maxLength={1000} value={reason} disabled={busy} aria-describedby={`${field}-hint`} onChange={(event) => setReason(event.target.value)}
        className="mt-1 block w-full rounded-md border border-stone-400 bg-white px-3 py-2 text-stone-900" />
      <FailureBox failure={failure} />
      <div className="mt-2 flex flex-wrap gap-3">
        <button className={primary} disabled={busy}>{busy ? "Saving…" : words.save}</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** Saves a new version whose checks match the files as they are now. */
export function RefreshChecks({ userId, proposalId, label }: Ids & { label: string }) {
  const { version, working, editing } = useGeneration();
  const { send, failure, busy } = useReview();
  return (
    <div className="mt-2">
      <button type="button" className={primary} disabled={busy || working || editing !== null}
        onClick={() => send(() => refreshChecks({ userId, proposalId, expectedVersion: version }))}>{busy ? "Saving…" : label}</button>
      <FailureBox failure={failure} />
    </div>
  );
}

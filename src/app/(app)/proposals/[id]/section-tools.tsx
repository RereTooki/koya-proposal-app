"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import { partLimits } from "@/lib/generation/parts";
import { partName, partsOf, sectionTitle, type AppSection, type WrittenSection } from "@/lib/generation/visible";
import { readSectionDraft, removeDraft, sectionDraftKey, writeDraft } from "@/lib/intake/draft-storage";
import { cleanText } from "@/lib/intake/validate";
import { useLeaveWarning } from "../unsaved-changes";
import { FailureBox } from "./failure-box";
import { GenerationStatus, primary, secondary, useGeneration } from "./generate-panel";
import { rebuildSection, saveSection } from "./review-actions";
import { useReview } from "./use-review";

type Texts = Record<string, string>;
type Common = { userId: string; proposalId: string; children: ReactNode };
const small = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-60";
const neverChanges = () => () => {};
const same = (a: Texts, b: Texts) => Object.keys(b).every((part) => cleanText(a[part] ?? "") === cleanText(b[part] ?? ""));

/** A section that Claude wrote. A person can edit it, or have only that section written again. */
export function WrittenSectionTools({ section, texts, children, ...ids }: Common & { section: WrittenSection; texts: Texts }) {
  const { needed, working, editing, asking, target, setEditing, ask } = useGeneration();
  // Unsaved words can only be read in the browser.
  const ready = useSyncExternalStore(neverChanges, () => true, () => false);
  const draftFound = ready && editing === null && readSectionDraft(sectionDraftKey(ids.userId, ids.proposalId))?.section === section;
  const title = sectionTitle(section);

  if (editing === section) return <SectionEditor section={section} saved={texts} {...ids} />;
  return (
    <>
      {children}
      {draftFound && <p role="status" className="mt-3 text-sm font-medium text-amber-900">You have unsaved changes to this section. Choose Edit to continue with them.</p>}
      <GenerationStatus section={section} />
      {!(asking && target === section) && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={small} disabled={!ready || editing !== null} aria-label={`Edit ${title}`} onClick={() => setEditing(section)}>Edit</button>
          <button type="button" className={small} disabled={!ready || editing !== null || working || needed.length > 0} aria-label={`Regenerate ${title}`} onClick={() => ask(section, "again")}>Regenerate</button>
        </div>
      )}
    </>
  );
}

function SectionEditor({ section, saved, userId, proposalId }: Omit<Common, "children"> & { section: WrittenSection; saved: Texts }) {
  const { version: pageVersion, underReview, run, setEditing } = useGeneration();
  const parts = partsOf(section);
  const title = sectionTitle(section);
  const key = sectionDraftKey(userId, proposalId);
  const [form, setForm] = useState(() => {
    const draft = readSectionDraft(key);
    const current = Object.fromEntries(parts.map((part) => [part, saved[part] ?? ""]));
    return draft?.section === section
      ? { texts: { ...current, ...draft.texts }, base: draft.base, version: draft.version, restoredFrom: draft.savedAt as number | null }
      : { texts: current, base: current, version: pageVersion, restoredFrom: null };
  });
  const { send, failure, setFailure, busy } = useReview();
  const [closed, setClosed] = useState(false);
  const first = useRef<HTMLTextAreaElement>(null);
  const { texts, base, version, restoredFrom } = form;
  const changed = !same(texts, base);
  const problems = parts.flatMap((part) => {
    const length = cleanText(texts[part]!).length;
    return length === 0 ? [`${partName(part)} is empty.`] : length > partLimits[part] ? [`${partName(part)} is over its limit.`] : [];
  });
  const conflict = failure?.conflict;

  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    if (closed) return;
    if (changed) writeDraft(key, { section, texts, base, version, savedAt: Date.now() });
    else removeDraft(key);
  }, [closed, changed, key, section, texts, base, version]);
  useLeaveWarning(changed && !closed);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problems.length > 0) return setFailure({ ok: false, message: `Nothing was saved. ${problems.join(" ")}` });
    if (!changed) return setFailure({ ok: false, message: "There are no changes to save." });
    send(() => saveSection({ userId, proposalId, expectedVersion: version, section, texts }), () => {
      setClosed(true);
      removeDraft(key);
    });
  }
  function cancel() {
    if (changed && !window.confirm("Discard your unsaved changes? This cannot be undone.")) return;
    setClosed(true);
    removeDraft(key);
    setEditing(null);
    // The page may have waited to show something newer.
    if (version !== pageVersion || failure?.conflict || (run?.resultVersion ?? 0) > pageVersion) window.location.reload();
  }
  function settle(keepMine: boolean) {
    if (!conflict) return;
    if (!keepMine && !window.confirm("Discard your changes and use the newer text? This cannot be undone.")) return;
    setForm({ texts: keepMine ? texts : conflict.texts, base: conflict.texts, version: conflict.version, restoredFrom: null });
    setFailure(null);
  }

  return (
    <form onSubmit={submit} aria-label={`Edit ${title}`} className="mt-2 space-y-4">
      {restoredFrom && <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">Your unsaved changes from {formatDateTime(restoredFrom)} have been restored. They are not saved yet.</p>}
      {underReview && <p className="text-sm text-amber-900">This proposal is submitted or approved. Saving creates a new version that needs its own approval.</p>}
      {parts.map((part, index) => {
        const length = cleanText(texts[part]!).length;
        return (
          <div key={part}>
            <label htmlFor={`edit-${part}`} className="mb-1 block text-sm font-medium">{partName(part)}</label>
            <textarea id={`edit-${part}`} ref={index === 0 ? first : undefined} rows={part === "deliverables" ? 6 : 8} value={texts[part]} disabled={busy}
              aria-describedby={`edit-${part}-count`} aria-invalid={length === 0 || length > partLimits[part]}
              onChange={(event) => setForm((current) => ({ ...current, texts: { ...current.texts, [part]: event.target.value } }))}
              className="block w-full rounded-md border border-stone-400 bg-white px-3 py-2 focus:outline-2 focus:outline-offset-1 focus:outline-teal-700 disabled:bg-stone-100" />
            <p id={`edit-${part}-count`} className={`mt-1 text-right text-sm tabular-nums ${length > partLimits[part] ? "font-semibold text-red-800" : "text-stone-600"}`}>
              {length.toLocaleString("en-GB")} of {partLimits[part].toLocaleString("en-GB")} characters
            </p>
          </div>
        );
      })}
      <p className="text-sm text-stone-600">Plain text. {section === "deliverables" && "Start each item with “- ”. "}The whole proposal is checked again for prices, dates and promises when you save.</p>
      <FailureBox failure={failure} />
      {conflict && (
        <section aria-label="Newer version" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="font-medium">Version {conflict.version} was saved by {conflict.savedBy}, {formatDateTime(conflict.savedAt)}.</p>
          {same(conflict.texts, base) ? <p className="mt-1 text-sm">It did not change this section.</p> : parts.map((part) => (
            <div key={part} className="mt-2">
              <p className="text-sm font-medium">{partName(part)} in version {conflict.version}</p>
              <p className="whitespace-pre-wrap wrap-anywhere">{conflict.texts[part]}</p>
            </div>
          ))}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className={secondary} onClick={() => settle(true)}>Keep my text for this section</button>
            <button type="button" className={secondary} onClick={() => settle(false)}>Use the newer text</button>
          </div>
        </section>
      )}
      <div className="flex flex-wrap gap-3">
        <button className={primary} disabled={busy || Boolean(conflict)}>{busy ? "Saving…" : "Save section"}</button>
        <button type="button" className={secondary} disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Timeline or Pricing. The app writes these from the call details, so there is nothing to type here. */
export function AppSectionTools({ section, userId, proposalId, children }: Common & { section: AppSection }) {
  const { version, underReview, working, editing } = useGeneration();
  const { send, failure, busy } = useReview();
  const title = sectionTitle(section);
  const field = section === "pricing" ? "price_type" : "proposed_timeline";
  const rebuild = (replaceEdited: boolean) => send(() => rebuildSection({ userId, proposalId, expectedVersion: version, section, replaceEdited }));
  return (
    <>
      {children}
      <p className="mt-2 text-sm text-stone-600">This text is copied from the call details. To change it, change the call details.</p>
      {failure?.needsConfirmation ? (
        <div role="group" aria-label={`Confirm rebuilding ${title}`} className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="font-semibold">{title} contains words the app did not write. Replace them?</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>Version {version} is kept and can be restored.</li>
            {underReview && <li>This proposal is submitted or approved. That approval will not apply to the new version.</li>}
          </ul>
          <button type="button" className={`mt-3 ${primary}`} disabled={busy || working} onClick={() => rebuild(true)}>Yes, replace the text</button>
        </div>
      ) : <FailureBox failure={failure} />}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {editing === null && <Link href={`/proposals/${proposalId}/edit#${field}`} className={small}>Change {title.toLowerCase()} in call details</Link>}
        <button type="button" className={small} disabled={busy || working || editing !== null} aria-label={`Rebuild ${title}`} onClick={() => rebuild(false)}>{busy ? "Rebuilding…" : "Rebuild from call details"}</button>
      </div>
    </>
  );
}

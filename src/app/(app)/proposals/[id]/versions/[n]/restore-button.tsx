"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { SaveFailure, SaveResult } from "../../../action-helpers";
import { restoreVersion } from "../../../actions";

type Props = { userId: string; proposalId: string; sourceVersion: number; currentVersion: number; underReview: boolean };

export function RestoreButton({ userId, proposalId, sourceVersion, currentVersion, underReview }: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startRestoring] = useTransition();
  const sending = useRef(false);
  const busy = pending || done;

  function restore() {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    startRestoring(async () => {
      let result: SaveResult;
      try {
        result = await restoreVersion({ userId, proposalId, sourceVersion, expectedVersion: currentVersion });
      } catch {
        result = { ok: false, message: "We could not confirm that this was restored. Try again: it will not be restored twice." };
      }
      if (result.ok) {
        setDone(true);
        router.push(result.href);
      } else {
        sending.current = false;
        setFailure(result);
      }
    });
  }

  return (
    <div className="space-y-3">
      {failure && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
          <p className="font-medium">{failure.message}</p>
          {failure.needsSignIn && <p className="mt-1"><a href="/login" target="_blank" rel="noopener" className="underline">Sign in using a new tab</a></p>}
        </div>
      )}
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">
          Restore this version
        </button>
      ) : (
        <section aria-label="Confirm restore" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <h2 className="font-semibold">Restore version {sourceVersion}?</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>A new version {currentVersion + 1} is created with the content of version {sourceVersion}.</li>
            <li>No saved version is changed or deleted.</li>
            <li>The new version needs its own approval. A price or timeline that is no longer confirmed must be confirmed again.</li>
            {underReview && <li>The current version is submitted or approved. That approval will not apply to the new version.</li>}
          </ul>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={restore} disabled={busy} className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900 disabled:opacity-60">
              {busy ? "Restoring…" : `Yes, restore version ${sourceVersion}`}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="rounded-md border border-stone-400 bg-white px-4 py-2 text-stone-900 hover:bg-stone-100">
              Cancel
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

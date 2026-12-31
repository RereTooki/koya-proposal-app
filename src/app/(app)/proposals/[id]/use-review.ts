import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ReviewResult } from "./review-actions";

export type ReviewFailure = Extract<ReviewResult, { ok: false }>;

/** How long to wait for the new page after a save before loading it the ordinary way. */
const STALLED_MS = 8_000;

/** Sends one change at a time, then opens the page for the version it made. */
export function useReview() {
  const router = useRouter();
  const [failure, setFailure] = useState<ReviewFailure | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sending = useRef(false);

  // The change is saved by now. If the page is slow to follow, nobody should be left at "Saving".
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => window.location.assign(saved), STALLED_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  function send(work: () => Promise<ReviewResult>, onSaved?: () => void) {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    start(async () => {
      let result: ReviewResult;
      try {
        result = await work();
      } catch {
        result = { ok: false, message: "We could not confirm that this was saved. Try again: this will not save it twice." };
      }
      if (!result.ok) {
        sending.current = false;
        return setFailure(result);
      }
      setSaved(result.href);
      onSaved?.();
      router.push(result.href);
    });
  }
  return { send, failure, setFailure, busy: pending || saved !== null };
}

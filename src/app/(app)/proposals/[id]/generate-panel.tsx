"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/lib/format";
import type { Run } from "@/lib/generation/runs";

type Props = {
  userId: string;
  proposalId: string;
  version: number;
  /** The latest run as the server saw it. Undefined when it could not be read. */
  latest: Run | null | undefined;
  /** Names of the required details that are still blank. */
  missing: string[];
  hasText: boolean;
  underReview: boolean;
};

type Notice = { text: string; signIn?: boolean; reload?: boolean };
type Reply = { ok?: boolean; code?: string; message?: string; run?: Run | null };

const POLL_MS = 2_000;
const lostMessage = "The connection was lost before we heard back. We are checking whether generation started.";
const notStarted = "Nothing appears to have started. Try again: repeating will not generate twice.";

export function GeneratePanel({ userId, proposalId, version, latest, missing, hasText, underReview }: Props) {
  const router = useRouter();
  const [run, setRun] = useState(latest ?? null);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState<null | "again" | "replace">(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const busy = useRef(false);
  /** One key for one intention to generate. It is kept until the server answers, so a repeat is recognised. */
  const requestKey = useRef<string | null>(null);
  const address = `/proposals/${proposalId}/generate`;
  const running = run?.status === "running";

  async function readStatus(): Promise<Reply | null> {
    try {
      const response = await fetch(address, { cache: "no-store" });
      const reply = (await response.json()) as Reply;
      return response.status === 401 ? { ...reply, code: "NOT_AUTHENTICATED" } : reply;
    } catch {
      return null;
    }
  }

  // While a run is open, or our request is waiting, ask the database how it stands.
  useEffect(() => {
    if (!running && !sending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const reply = await readStatus();
      if (stopped) return;
      if (reply?.code === "NOT_AUTHENTICATED") return setNotice({ text: reply.message!, signIn: true });
      const found = reply?.run;
      if (found?.status === "running") setRun(found);
      // Our own request reports its own result, so only a run we are watching is finished here.
      else if (found && !sending && found.id === run?.id) {
        setRun(found);
        router.refresh();
        return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running, sending, run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** After a lost reply: look for a run that was not there before. */
  async function recover() {
    setChecking(true);
    setNotice({ text: lostMessage });
    for (let attempt = 0; attempt < 3; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const found = (await readStatus())?.run;
      if (found && found.id !== latest?.id) {
        requestKey.current = null;
        setNotice(null);
        setRun(found);
        if (found.status !== "running") router.refresh();
        setChecking(false);
        return;
      }
    }
    setChecking(false);
    setNotice({ text: notStarted, reload: true });
  }

  async function generate(replaceEdited: boolean) {
    if (busy.current) return;
    busy.current = true;
    requestKey.current ??= crypto.randomUUID();
    setAsking(null);
    setNotice(null);
    setRun(null);
    setSending(true);
    let reply: Reply | null = null;
    try {
      const response = await fetch(address, { method: "POST", body: JSON.stringify({ userId, requestKey: requestKey.current, expectedVersion: version, replaceEdited }) });
      reply = (await response.json()) as Reply;
    } catch {
      reply = null;
    }
    setSending(false);
    if (!reply || (!reply.ok && !reply.code)) {
      busy.current = false;
      return recover();
    }
    requestKey.current = null;
    busy.current = false;
    if (reply.run) {
      setRun(reply.run);
      if (reply.run.status !== "running") router.refresh();
    } else if (reply.code === "CONFIRM_REPLACE") {
      setRun(latest ?? null);
      setAsking("replace");
    } else {
      setRun(latest ?? null);
      setNotice({
        text: reply.message ?? "Something went wrong. Nothing was changed.",
        signIn: reply.code === "NOT_AUTHENTICATED",
        reload: ["VERSION_CONFLICT", "OTHER_ACCOUNT", "GENERATION_ACTIVE", "unavailable"].includes(reply.code!),
      });
    }
  }

  const working = sending || running || checking;
  const succeeded = !working && !notice && run?.status === "succeeded" && run.resultVersion === version;
  // An old failure is not shown again once a later version has been saved.
  const failed = !working && !notice && run && run.status !== "running" && run.status !== "succeeded"
    && version <= run.baseVersion + (run.status === "discarded" ? 1 : 0) ? run.message : null;
  const primary = "rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900 disabled:opacity-60";
  const secondary = "rounded-md border border-stone-400 bg-white px-4 py-2 text-stone-900 hover:bg-stone-100";

  return (
    <section aria-labelledby="generate" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="generate" className="text-lg font-semibold">{hasText ? "Generate the text again" : "Generate the proposal text"}</h2>

      {missing.length > 0 ? (
        <div className="mt-2">
          <p>Before you can generate, add these to the call details:</p>
          <ul className="mt-1 list-disc pl-5">{missing.map((name) => <li key={name}>{name}</li>)}</ul>
        </div>
      ) : (
        !working && (
          <p className="mt-2 text-stone-700">
            Ready to generate. Claude writes the Introduction, Proposed Solution, Deliverables and Next Steps. Timeline and Pricing are copied from
            your call details, or shown as “To be confirmed”. Nothing is sent to the client.
          </p>
        )
      )}
      {latest === undefined && <p className="mt-2 text-sm text-amber-900">We could not check whether generation is already running. Reload the page to check.</p>}

      {working && (
        <div role="status" className="mt-3 flex items-start gap-3 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 text-teal-950">
          <span aria-hidden="true" className="mt-1 size-4 shrink-0 animate-spin rounded-full border-2 border-teal-800 border-t-transparent motion-reduce:animate-none" />
          <div>
            {running ? (
              <>
                <p className="font-medium">Generation in progress</p>
                <p className="text-sm">Started {formatDateTime(run.startedAt)}. It can take a few minutes. You can leave this page and come back: the result is saved.</p>
              </>
            ) : (
              <p className="font-medium">{checking ? lostMessage : "Starting generation…"}</p>
            )}
          </div>
        </div>
      )}
      {succeeded && (
        <p role="status" className="mt-3 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 font-medium text-teal-950">
          The text was generated and saved as version {version}. Read it carefully before you submit it: it can contain mistakes.
        </p>
      )}
      {failed && <p role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">{failed} Your earlier version is unchanged.</p>}
      {notice && !checking && (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
          <p>{notice.text}</p>
          {notice.signIn && <p className="mt-1"><a href="/login" target="_blank" rel="noopener" className="underline">Sign in using a new tab</a></p>}
          {notice.reload && <button type="button" onClick={() => window.location.reload()} className="mt-2 underline">Reload the page</button>}
        </div>
      )}

      {asking ? (
        <div role="group" aria-label="Confirm generation" className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="font-semibold">{asking === "replace" ? "Replace the text that was edited by hand?" : "Generate the text again?"}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>A new version {version + 1} is created. Version {version} is kept and can be restored.</li>
            {asking === "replace" && <li>Words that a person changed are replaced by new generated text in the new version.</li>}
            {underReview && <li>This proposal is submitted or approved. That approval will not apply to the new version.</li>}
          </ul>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={() => generate(asking === "replace")} className={primary}>{asking === "replace" ? "Yes, replace the text" : "Yes, generate again"}</button>
            <button type="button" onClick={() => setAsking(null)} className={secondary}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className={`mt-3 ${primary}`} disabled={working || missing.length > 0} onClick={() => (hasText ? setAsking("again") : generate(false))}>
          {working ? "Generating…" : hasText ? "Generate again" : "Generate proposal"}
        </button>
      )}
    </section>
  );
}

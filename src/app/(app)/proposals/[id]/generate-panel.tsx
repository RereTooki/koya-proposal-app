"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import type { Run } from "@/lib/generation/runs";
import { sectionTitle, type WrittenSection } from "@/lib/generation/visible";

type ProviderProps = {
  userId: string;
  proposalId: string;
  version: number;
  /** The latest run as the server saw it. Undefined when it could not be read. */
  latest: Run | null | undefined;
  underReview: boolean;
  /** What must be added to the call details first. The server refuses for the same reasons. */
  needed: Needed[];
  children: ReactNode;
};
export type Needed = { name: string; message: string; /** Words of the field that led to this. */ evidence?: string | null; suggestions?: string[] };

type Notice = { text: string; signIn?: boolean; reload?: boolean };
type Reply = { ok?: boolean; code?: string; message?: string; run?: Run | null };

const POLL_MS = 2_000;
const lostMessage = "The connection was lost before we heard back. We are checking whether generation started.";
const notStarted = "Nothing appears to have started. Try again: repeating will not generate twice.";

type Generation = {
  version: number; underReview: boolean; needed: Needed[]; run: Run | null; target: WrittenSection | null; shown: WrittenSection | null;
  asking: null | "again" | "replace"; notice: Notice | null; sending: boolean; checking: boolean; running: boolean; working: boolean;
  succeeded: boolean; failed: string | null;
  editing: WrittenSection | null; setEditing: (section: WrittenSection | null) => void;
  ask: (section: WrittenSection | null, question: "again" | null) => void; generate: (replaceEdited: boolean) => Promise<void>; cancel: () => void;
};
const Context = createContext<Generation | null>(null);
export function useGeneration(): Generation {
  const value = useContext(Context);
  if (!value) throw new Error("GenerationProvider is missing");
  return value;
}

export const primary = "rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900 disabled:opacity-60";
export const secondary = "rounded-md border border-stone-400 bg-white px-4 py-2 text-stone-900 hover:bg-stone-100 disabled:opacity-60";

/** One place asks, waits and reports, for the whole proposal and for each section, so only one can run. */
export function GenerationProvider({ userId, proposalId, version, latest, underReview, needed, children }: ProviderProps) {
  const router = useRouter();
  const [run, setRun] = useState(latest ?? null);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState<null | "again" | "replace">(null);
  /** The section the messages below are about. Null means the whole proposal. */
  const [target, setTarget] = useState<WrittenSection | null>(latest?.section ?? null);
  /** A section open for editing. Nothing else may replace the page while words are unsaved. */
  const [editing, setEditing] = useState<WrittenSection | null>(null);
  const editingNow = useRef(false);
  useEffect(() => { editingNow.current = editing !== null; }, [editing]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const busy = useRef(false);
  /** One key for one intention to generate. It is kept until the server answers, so a repeat is recognised. */
  const requestKey = useRef<string | null>(null);
  const address = `/proposals/${proposalId}/generate`;
  const running = run?.status === "running";

  /** Reloading the page's data closes an open editor, so it waits while one is open. */
  const refresh = () => { if (!editingNow.current) router.refresh(); };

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
        refresh();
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
        if (found.status !== "running") refresh();
        setChecking(false);
        return;
      }
    }
    setChecking(false);
    setNotice({ text: notStarted, reload: true });
  }

  async function generate(replaceEdited: boolean) {
    const section = target;
    if (busy.current) return;
    busy.current = true;
    requestKey.current ??= crypto.randomUUID();
    setAsking(null);
    setNotice(null);
    setRun(null);
    setSending(true);
    let reply: Reply | null = null;
    try {
      const response = await fetch(address, { method: "POST", body: JSON.stringify({ userId, requestKey: requestKey.current, expectedVersion: version, replaceEdited, section }) });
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
      if (reply.run.status !== "running") refresh();
    } else if (reply.code === "CONFIRM_REPLACE") {
      setRun(latest ?? null);
      setAsking("replace");
    } else {
      setRun(latest ?? null);
      // The answer is kept with these details, so the page can list what to change, now and after a reload.
      const listed = ["DETAILS_UNCLEAR", "DETAILS_INCOMPLETE", "INSTRUCTIONS_FOUND", "DETAILS_CONTRADICT"].includes(reply.code!);
      const reviewed = listed && !section && !editingNow.current;
      if (listed) refresh();
      setNotice({
        text: reviewed ? "Nothing was generated, because the call details need more work first. What to change is listed here. Your details are saved." : reply.message ?? "Something went wrong. Nothing was changed.",
        signIn: reply.code === "NOT_AUTHENTICATED",
        reload: ["VERSION_CONFLICT", "OTHER_ACCOUNT", "GENERATION_ACTIVE", "SCREENING_ACTIVE", "unavailable"].includes(reply.code!),
      });
    }
  }


  const working = sending || running || checking;
  const shown = run ? run.section : target;
  const succeeded = !working && !notice && run?.status === "succeeded" && run.resultVersion === version;
  // An old failure is not shown again once a later version has been saved.
  const failed = !working && !notice && run && run.status !== "running" && run.status !== "succeeded"
    && version <= run.baseVersion + (run.status === "discarded" ? 1 : 0) ? run.message : null;
  /** Asks first. Saying yes calls generate. */
  function ask(section: WrittenSection | null, question: "again" | null) {
    if (busy.current) return;
    // A new intention gets a new key. Repeating the same one after a lost reply keeps it.
    if (section !== target) requestKey.current = null;
    setTarget(section);
    setNotice(null);
    setAsking(question);
  }

  return (
    <Context.Provider value={{ version, underReview, needed, run, target, shown, asking, notice, sending, checking, running, working, succeeded, failed, editing, setEditing, ask, generate, cancel: () => setAsking(null) }}>
      {children}
    </Context.Provider>
  );
}

/** Progress, results and questions about one section, or about the whole proposal. */
export function GenerationStatus({ section }: { section: WrittenSection | null }) {
  const { version, underReview, run, target, shown, asking, notice, checking, running, working, succeeded, failed, generate, cancel } = useGeneration();
  const title = section && sectionTitle(section);
  const mine = shown === section;
  return (
    <>
      {working && mine && (
        <div role="status" className="mt-3 flex items-start gap-3 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 text-teal-950">
          <span aria-hidden="true" className="mt-1 size-4 shrink-0 animate-spin rounded-full border-2 border-teal-800 border-t-transparent motion-reduce:animate-none" />
          <div>
            {running ? (
              <>
                <p className="font-medium">{title ? `Regenerating ${title}` : "Generation in progress"}</p>
                <p className="text-sm">Started {formatDateTime(run!.startedAt)}. It can take a few minutes. You can leave this page and come back: the result is saved.</p>
              </>
            ) : (
              <p className="font-medium">{checking ? lostMessage : "Checking the details, then starting…"}</p>
            )}
          </div>
        </div>
      )}
      {succeeded && mine && (
        <p role="status" className="mt-3 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 font-medium text-teal-950">
          {title ? `${title} was regenerated and saved as version ${version}. Every other section is unchanged.` : `The text was generated and saved as version ${version}.`} Read it carefully before you submit it: it can contain mistakes.
        </p>
      )}
      {failed && mine && <p role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">{failed} Your earlier version is unchanged.</p>}
      {notice && !checking && target === section && (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
          <p>{notice.text}</p>
          {notice.signIn && <p className="mt-1"><a href="/login" target="_blank" rel="noopener" className="underline">Sign in using a new tab</a></p>}
          {notice.reload && <button type="button" onClick={() => window.location.reload()} className="mt-2 underline">Reload the page</button>}
        </div>
      )}
      {asking && target === section && (
        <div role="group" aria-label={title ? `Confirm regenerating ${title}` : "Confirm generation"} className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="font-semibold">
            {asking === "replace" ? (title ? `${title} was edited by hand. Replace those words?` : "Replace the text that was edited by hand?") : title ? `Regenerate ${title}?` : "Generate the text again?"}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>A new version {version + 1} is created. Version {version} is kept and can be restored.</li>
            {title && <li>Only {title} is written again. Every other section stays exactly as it is.</li>}
            {asking === "replace" && <li>Words that a person changed are replaced by new generated text in the new version.</li>}
            {underReview && <li>This proposal is submitted or approved. That approval will not apply to the new version.</li>}
          </ul>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={() => generate(asking === "replace")} className={primary}>{asking === "replace" ? "Yes, replace the text" : title ? `Yes, regenerate ${title}` : "Yes, generate again"}</button>
            <button type="button" onClick={cancel} className={secondary}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}

/** Each detail to review, the words that led to it, and what could be added. */
export function NeededItems({ items }: { items: Needed[] }) {
  return items.map(({ name, message, evidence, suggestions }, index) => (
    <li key={`${name}-${index}`} className="wrap-anywhere">
      <span className="font-medium">{name}:</span> {message}
      {evidence && <span className="block text-sm text-stone-700">Found in this field: “{evidence}”</span>}
      {suggestions && suggestions.length > 0 && <span className="block text-sm text-stone-700">It would help to add: {suggestions.join("; ")}.</span>}
    </li>
  ));
}

type PanelProps = {
  hasText: boolean;
  /** True when the server could not read the latest run. */
  unknown: boolean;
};

export function GeneratePanel({ hasText, unknown }: PanelProps) {
  const { needed, target, asking, working, editing, ask, generate } = useGeneration();
  return (
    <section aria-labelledby="generate" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="generate" className="text-lg font-semibold">{hasText ? "Generate the text again" : "Generate the proposal text"}</h2>

      {needed.length > 0 ? (
        <div className="mt-2">
          <p>Before you can {hasText ? "generate again or regenerate a section" : "generate"}, review these call details:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5"><NeededItems items={needed} /></ul>
        </div>
      ) : (
        !working && (
          <p className="mt-2 text-stone-700">
            Ready to generate. Claude writes the Introduction, Proposed Solution, Deliverables and Next Steps. Timeline and Pricing are copied from
            your call details, or shown as “To be confirmed”. Nothing is sent to the client.
          </p>
        )
      )}
      {unknown && <p className="mt-2 text-sm text-amber-900">We could not check whether generation is already running. Reload the page to check.</p>}

      <GenerationStatus section={null} />
      {editing && <p className="mt-2 text-sm text-stone-600">Save or cancel the section you are editing first.</p>}

      {!(asking && target === null) && (
        <button type="button" className={`mt-3 ${primary}`} disabled={working || editing !== null || needed.length > 0} onClick={() => (hasText ? ask(null, "again") : generate(false))}>
          {working ? "Generating…" : hasText ? "Generate again" : "Generate proposal"}
        </button>
      )}
    </section>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent, type ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import { draftKey, readDraft, removeDraft, writeDraft } from "@/lib/intake/draft-storage";
import { blankValues, choiceLabel, describeChoice, hasChanges, mergeLatest, visibleValues, type Conflicts, type Values } from "@/lib/intake/form-values";
import { currencies, formatMoney, parseMoney, type Currency } from "@/lib/intake/money";
import { minimums } from "@/lib/intake/quality";
import { cleanText, labels, limits, validateIntake, type FieldMessages, type IntakeField } from "@/lib/intake/validate";
import type { SaveFailure, SaveResult } from "./action-helpers";
import { createProposal, saveProposal } from "./actions";
import { useLeaveWarning } from "./unsaved-changes";

type Props = {
  userId: string;
  salespersonName: string;
  /** Left out for a new proposal. */
  proposal?: { id: string; version: number; values: Values };
};
type FormState = { values: Values; base: Values; version: number | null; conflicts: Conflicts; submissionKey: string | null; notice: string | null };

const currencyNames: Record<Currency, string> = { NGN: "Nigerian naira", USD: "US dollar", GBP: "British pound", EUR: "Euro" };
const priceTypes = [["", "Not known yet"], ["fixed", "Fixed price"], ["range", "Price range"]] as const;
const boxClass = "block w-full rounded-md border bg-white px-3 py-2 focus:outline-2 focus:outline-offset-1 focus:outline-teal-700 disabled:bg-stone-100";

const neverChanges = () => () => {};

/** Unsaved text can only be read in the browser, so the form is locked until the browser has loaded it. */
export function IntakeForm(props: Props) {
  const ready = useSyncExternalStore(neverChanges, () => true, () => false);
  return <EditableForm key={ready ? "ready" : "loading"} ready={ready} {...props} />;
}

function openForm({ userId, proposal }: Props, ready: boolean): FormState {
  const saved = proposal?.values ?? blankValues;
  const version = proposal?.version ?? null;
  const fresh = { values: saved, base: saved, version, conflicts: {}, submissionKey: null, notice: null };
  const draft = ready ? readDraft(draftKey(userId, proposal?.id ?? null)) : null;
  if (!draft) return fresh;
  const notice = `Your unsaved changes from ${formatDateTime(draft.savedAt)} have been restored. They are not saved yet.`;
  if (draft.version === version) return { ...fresh, values: draft.values, conflicts: draft.conflicts, submissionKey: draft.submissionKey, notice };
  const merged = mergeLatest(draft.base, draft.values, saved, draft.conflicts);
  return hasChanges(merged.values, saved)
    ? { ...fresh, ...merged, notice: `${notice} Version ${version} was saved in the meantime, and has been combined with them.` }
    : fresh;
}

function EditableForm({ ready, ...props }: Props & { ready: boolean }) {
  const { userId, salespersonName, proposal } = props;
  const router = useRouter();
  const [form, setForm] = useState(() => openForm(props, ready));
  const [attempts, setAttempts] = useState(0);
  const [serverErrors, setServerErrors] = useState<FieldMessages>({});
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [closed, setClosed] = useState(false);
  const [pending, startSaving] = useTransition();
  const saving = useRef(false);
  const summary = useRef<HTMLDivElement>(null);
  const { values, base, version, conflicts, submissionKey, notice } = form;
  const conflictList = Object.entries(conflicts) as [IntakeField, Partial<Values>][];
  const storageKey = draftKey(userId, proposal?.id ?? null);
  const changed = hasChanges(values, base);

  const check = validateIntake(visibleValues(values));
  const errors: FieldMessages = attempts === 0 ? {} : { ...serverErrors, ...(check.ok ? {} : check.errors) };
  const errorList = Object.entries(errors) as [IntakeField, string][];
  const locked = !ready || pending || closed;

  useEffect(() => {
    if (attempts > 0) summary.current?.focus();
  }, [attempts]);

  useEffect(() => {
    if (!ready || closed) return;
    if (!changed) removeDraft(storageKey);
    else writeDraft(storageKey, { values, base, version, conflicts, submissionKey: submissionKey ?? crypto.randomUUID(), savedAt: Date.now() });
  }, [ready, closed, changed, storageKey, values, base, version, conflicts, submissionKey]);
  useLeaveWarning(changed && !closed);

  function change(name: IntakeField, value: string) {
    setForm((current) => ({ ...current, values: { ...current.values, [name]: value } }));
    setServerErrors((current) => ({ ...current, [name]: undefined }));
  }

  function fail(result: SaveFailure) {
    setFailure(result);
    setServerErrors(result.errors ?? {});
    setAttempts((count) => count + 1);
  }

  /** Leaves on purpose, so nothing is kept in the browser. */
  function leave(href: string) {
    setClosed(true);
    removeDraft(storageKey);
    router.push(href);
  }

  function cancel() {
    if (!changed || window.confirm("Discard your unsaved changes? This cannot be undone.")) leave(proposal ? `/proposals/${proposal.id}` : "/dashboard");
  }

  function discard() {
    if (!window.confirm("Discard your unsaved changes? This cannot be undone.")) return;
    setForm((current) => ({ ...current, values: base, conflicts: {}, submissionKey: null, notice: null }));
    setFailure(null);
    setServerErrors({});
    setAttempts(0);
  }

  function loadLatest(keepMine: boolean) {
    const latest = failure?.conflict;
    if (!latest) return;
    if (!keepMine && !window.confirm(`Discard your changes and load version ${latest.version}? This cannot be undone.`)) return;
    const merged = keepMine ? mergeLatest(base, values, latest.values) : { values: latest.values, conflicts: {} };
    setForm((current) => ({
      ...current, ...merged, base: latest.values, version: latest.version,
      notice: keepMine ? `Version ${latest.version} is loaded with your changes added. Check the form, then save.` : `Version ${latest.version} is loaded.`,
    }));
    setFailure(null);
    setServerErrors({});
    setAttempts(0);
  }

  function resolve(name: IntakeField, takeTheirs: boolean) {
    setForm((current) => {
      const { [name]: theirs, ...rest } = current.conflicts;
      return { ...current, conflicts: rest, values: takeTheirs ? { ...current.values, ...theirs } : current.values };
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    // A half-typed date reads as blank, so ask the browser whether something was typed.
    const date = event.currentTarget.elements.namedItem("date_of_call");
    const dateError = date instanceof HTMLInputElement && date.validity.badInput ? { date_of_call: "Enter a real date." } : {};
    if (!check.ok || dateError.date_of_call) {
      return fail({ ok: false, message: "Nothing was saved. Correct the fields below.", errors: dateError });
    }

    if (conflictList.length > 0) return fail({ ok: false, message: "Nothing was saved. First choose which text to keep below." });
    if (proposal && !changed) return fail({ ok: false, message: "There are no changes to save." });

    saving.current = true;
    setFailure(null);
    // Kept with the unsaved text, so a repeat is recognised even after a refresh.
    const key = submissionKey ?? crypto.randomUUID();
    if (!submissionKey) setForm((current) => ({ ...current, submissionKey: key }));
    const content = { userId, values: visibleValues(values) };
    startSaving(async () => {
      let result: SaveResult;
      try {
        result = await (proposal
          ? saveProposal({ ...content, proposalId: proposal.id, expectedVersion: version })
          : createProposal({ ...content, submissionKey: key }));
      } catch {
        result = { ok: false, message: "The connection was lost, so we could not confirm that this was saved. Your text is still here. Save again: this will not save it twice." };
      }
      if (result.ok) {
        // Stay locked until the next page replaces this one.
        leave(result.href);
      } else {
        saving.current = false;
        fail(result);
      }
    });
  }

  const text = (name: IntakeField, hint: string, options: { needed?: string; rows?: number; type?: string; warning?: string } = {}) => {
    const limit = name in limits && name !== "client_email" && name !== "date_of_call" ? limits[name as keyof typeof limits] : undefined;
    const length = cleanText(values[name]).length;
    const props = {
      id: name, name, value: values[name], disabled: locked, "aria-invalid": Boolean(errors[name]),
      "aria-describedby": `${name}-hint${errors[name] ? ` ${name}-error` : ""}${options.warning ? ` ${name}-warning` : ""}`,
      className: `${boxClass} ${errors[name] ? "border-red-700" : "border-stone-400"}`,
      onChange: (event: { target: { value: string } }) => change(name, event.target.value),
    };
    return (
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <label htmlFor={name} className="font-medium">{labels[name]}</label>
          {options.needed && <span className="text-sm text-stone-600">{options.needed}</span>}
        </div>
        <p id={`${name}-hint`} className="mb-1.5 text-sm text-stone-600">{hint}</p>
        {options.rows ? <textarea rows={options.rows} {...props} /> : <input type={options.type ?? "text"} autoComplete="off" {...props} />}
        <div className="mt-1 flex justify-between gap-4 text-sm">
          <div>
            {errors[name] && <p id={`${name}-error`} className="text-red-800">{errors[name]}</p>}
            {options.warning && <p id={`${name}-warning`} className="text-amber-900">{options.warning}</p>}
          </div>
          {limit && (
            <span data-testid={`${name}-count`} className={`shrink-0 tabular-nums ${length > limit ? "font-semibold text-red-800" : "text-stone-600"}`}>
              {length.toLocaleString("en-GB")} / {limit.toLocaleString("en-GB")}
            </span>
          )}
        </div>
      </div>
    );
  };

  const toSave = "Required";
  const toGenerate = "Needed before generating";
  const toSubmit = "Needed before submission";

  return (
    <form onSubmit={submit} method="post" noValidate className="mt-2 space-y-6">
      {version && <p className="text-stone-600">You are editing version {version}. Saving creates a new version and keeps this one.</p>}
      {failure && (
        <div ref={summary} tabIndex={-1} role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
          <p className="font-medium">{failure.message}</p>
          {failure.needsSignIn && <p className="mt-1"><a href="/login" target="_blank" rel="noopener" className="underline">Sign in using a new tab</a></p>}
          {errorList.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {errorList.map(([name, message]) => message && <li key={name}><a href={`#${name}`} className="underline">{message}</a></li>)}
            </ul>
          )}
          {failure.conflict && (
            <div className="mt-2 text-sm">
              <p>Version {failure.conflict.version} was saved by {failure.conflict.savedBy}, on {formatDateTime(failure.conflict.savedAt)}.</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="button" onClick={() => loadLatest(true)} className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">Load version {failure.conflict.version} and add my changes</button>
                <button type="button" onClick={() => loadLatest(false)} className="rounded-md border border-stone-400 bg-white px-4 py-2 text-stone-900 hover:bg-stone-100">Discard my changes</button>
              </div>
            </div>
          )}
        </div>
      )}
      {notice && !failure?.conflict && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 text-teal-950">
          <p>{notice}</p>
          {changed && <button type="button" onClick={discard} disabled={locked} className="text-sm underline">Discard unsaved changes</button>}
        </div>
      )}
      {conflictList.length > 0 && (
        <section aria-label="Choose which text to keep" className="space-y-4 rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <p className="font-medium">You and version {version} both changed the items below. Choose which to keep.</p>
          {conflictList.map(([name, theirs]) => (
            <div key={name} role="group" aria-label={choiceLabel(name)} className="border-t border-amber-200 pt-3">
              <p className="font-medium">{choiceLabel(name)}</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <Choice title="Yours" text={describeChoice(name, values)} action="Keep mine" onChoose={() => resolve(name, false)} />
                <Choice title={`Version ${version}`} text={describeChoice(name, theirs)} action={`Use version ${version}`} onChoose={() => resolve(name, true)} />
              </div>
            </div>
          ))}
        </section>
      )}

      <Section title="Client and call">
        <div className="grid gap-5 sm:grid-cols-2">
          {text("client_name", "The person you spoke to.", { needed: toSave, warning: check.warnings.client_name })}
          {text("company_name", "Their company or organisation.", { needed: toSave, warning: check.warnings.company_name })}
          {text("client_email", "Where the approved proposal will be sent.", { needed: toSubmit, type: "email", warning: check.warnings.client_email })}
          {text("date_of_call", "Today or earlier.", { needed: toSubmit, type: "date", warning: check.warnings.date_of_call })}
        </div>
        <div>
          <p className="font-medium">Salesperson</p>
          <p>{salespersonName} <span className="text-sm text-stone-600">(taken from your account)</span></p>
        </div>
      </Section>

      <Section title="What the client needs">
        {text("client_needs_summary", `The problem they want to solve, in at least ${minimums.client_needs_summary.words} words. Use their own terms where possible.`, { needed: toGenerate, rows: 5 })}
        {text("project_scope", `What they want built or delivered, in at least ${minimums.project_scope.words} words, and anything that is not included.`, { needed: toGenerate, rows: 5 })}
        {text("goals_and_objectives", "The results they want, such as fewer errors or faster orders.", { needed: toSubmit, rows: 4 })}
        {text("recommended_services", "The services or deliverables you suggest.", { needed: toSubmit, rows: 4 })}
      </Section>

      <Section title="Timeline and price" note="Record only what was discussed. Anything left blank stays marked as unknown, and nothing is filled in for you.">
        {text("proposed_timeline", "For example: 8 weeks, starting in February.", { needed: toSubmit, warning: check.warnings.proposed_timeline })}
        <fieldset id="price_type" disabled={locked} tabIndex={-1}>
          <legend className="flex w-full flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-medium">{labels.price_type}</span>
            <span className="text-sm text-stone-600">{toSubmit}</span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {priceTypes.map(([value, name]) => (
              <label key={name} className="flex items-center gap-2">
                <input type="radio" name="price_type" value={value} checked={values.price_type === value} onChange={() => change("price_type", value)} className="size-4 accent-teal-800" />
                {name}
              </label>
            ))}
          </div>
          {errors.price_type && <p className="mt-1 text-sm text-red-800">{errors.price_type}</p>}
        </fieldset>
        {values.price_type !== "" && (
          <div className="grid gap-5 sm:grid-cols-3">
            <div>
              <label htmlFor="currency" className="font-medium">{labels.currency}</label>
              <p id="currency-hint" className="mb-1.5 text-sm text-stone-600">Amounts are never converted.</p>
              <select id="currency" name="currency" value={values.currency} disabled={locked} aria-describedby="currency-hint" aria-invalid={Boolean(errors.currency)}
                onChange={(event) => change("currency", event.target.value)} className={`${boxClass} border-stone-400`}>
                <option value="">Not known yet</option>
                {currencies.map((code) => <option key={code} value={code}>{code} ({currencyNames[code]})</option>)}
              </select>
              {errors.currency && <p className="mt-1 text-sm text-red-800">{errors.currency}</p>}
            </div>
            <Amount name="price_min" label={values.price_type === "fixed" ? "Amount" : "Lowest price"} values={values} errors={errors} locked={locked} change={change} warning={check.warnings.price_min} />
            {values.price_type === "range" && <Amount name="price_max" label="Highest price" values={values} errors={errors} locked={locked} change={change} />}
          </div>
        )}
        {text("pricing_note", "Optional. For example: the client will confirm the budget on Friday.", { rows: 2, warning: check.warnings.pricing_note })}
      </Section>

      <div className="flex flex-wrap items-center gap-4 border-t border-stone-200 pt-5">
        <button disabled={locked} className="rounded-md bg-teal-800 px-5 py-2.5 font-medium text-white hover:bg-teal-900 disabled:opacity-60">
          {pending || closed ? "Saving…" : proposal ? "Save new version" : "Save draft"}
        </button>
        <button type="button" onClick={cancel} disabled={locked} className="rounded-md px-3 py-2.5 text-teal-900 underline">Cancel</button>
        <p className="basis-full text-sm text-stone-600">
          {proposal ? "Saving keeps your changes private to you. It does not" : "Saving a draft keeps it private to you. It does not"}{" "}
          submit the proposal for approval or send anything to the client.
        </p>
      </div>
    </form>
  );
}

function Choice({ title, text, action, onChoose }: { title: string; text: string; action: string; onChoose: () => void }) {
  return (
    <div className="flex flex-col rounded-md border border-stone-300 bg-white p-3 text-stone-900">
      <p className="text-sm text-stone-600">{title}</p>
      <p className="mt-1 max-h-48 grow overflow-y-auto whitespace-pre-wrap wrap-anywhere">{text}</p>
      <button type="button" onClick={onChoose} className="mt-3 self-start rounded-md border border-stone-400 px-3 py-1.5 text-sm hover:bg-stone-100">{action}</button>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="space-y-5 rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {note && <p className="mt-1 text-sm text-stone-600">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Amount({ name, label, values, errors, locked, change, warning }: {
  name: "price_min" | "price_max"; label: string; values: Values; errors: FieldMessages; locked: boolean; change: (name: IntakeField, value: string) => void; warning?: string;
}) {
  const amount = parseMoney(values[name]);
  const currency = currencies.find((code) => code === values.currency);
  return (
    <div>
      <label htmlFor={name} className="font-medium">{label}</label>
      <p id={`${name}-hint`} className="mb-1.5 text-sm text-stone-600">Such as 5,000,000 or 1250.50.</p>
      <input id={name} name={name} inputMode="decimal" autoComplete="off" value={values[name]} disabled={locked} aria-invalid={Boolean(errors[name])}
        aria-describedby={`${name}-hint ${name}-result${warning ? ` ${name}-warning` : ""}`} onChange={(event) => change(name, event.target.value)}
        className={`${boxClass} ${errors[name] ? "border-red-700" : "border-stone-400"}`} />
      <p id={`${name}-result`} className={`mt-1 text-sm ${errors[name] ? "text-red-800" : "text-stone-600"}`}>
        {errors[name] ?? (amount.ok && currency ? `Will be saved as ${formatMoney(amount.minor, currency)}` : "")}
      </p>
      {warning && <p id={`${name}-warning`} className="mt-1 text-sm text-amber-900">{warning}</p>}
    </div>
  );
}

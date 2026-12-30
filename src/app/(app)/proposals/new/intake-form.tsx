"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent, type ReactNode } from "react";
import { currencies, formatMoney, parseMoney, type Currency } from "@/lib/intake/money";
import { cleanText, labels, limits, validateIntake, type FieldMessages, type IntakeField } from "@/lib/intake/validate";
import { createProposal, type CreateResult } from "./actions";

type Values = Record<IntakeField, string>;
type Failure = Extract<CreateResult, { ok: false }>;

const blank: Values = {
  client_name: "", company_name: "", client_email: "", date_of_call: "", client_needs_summary: "", project_scope: "",
  goals_and_objectives: "", recommended_services: "", proposed_timeline: "", price_type: "", currency: "", price_min: "", price_max: "", pricing_note: "",
};
const currencyNames: Record<Currency, string> = { NGN: "Nigerian naira", USD: "US dollar", GBP: "British pound", EUR: "Euro" };
const priceTypes = [["", "Not known yet"], ["fixed", "Fixed price"], ["range", "Price range"]] as const;
const boxClass = "block w-full rounded-md border bg-white px-3 py-2 focus:outline-2 focus:outline-offset-1 focus:outline-teal-700 disabled:bg-stone-100";

/** Amounts that are hidden by the chosen price type are not sent. */
function visibleValues(values: Values): Values {
  if (values.price_type === "") return { ...values, currency: "", price_min: "", price_max: "" };
  return values.price_type === "fixed" ? { ...values, price_max: "" } : values;
}

const neverChanges = () => () => {};

export function IntakeForm({ salespersonName }: { salespersonName: string }) {
  const router = useRouter();
  // Until the page's code has loaded, a submit would reload the page and lose the text.
  const ready = useSyncExternalStore(neverChanges, () => true, () => false);
  const [values, setValues] = useState(blank);
  const [attempts, setAttempts] = useState(0);
  const [serverErrors, setServerErrors] = useState<FieldMessages>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startSaving] = useTransition();
  const submissionKey = useRef<string | null>(null);
  const saving = useRef(false);
  const summary = useRef<HTMLDivElement>(null);

  const check = validateIntake(visibleValues(values));
  const errors: FieldMessages = attempts === 0 ? {} : { ...serverErrors, ...(check.ok ? {} : check.errors) };
  const errorList = Object.entries(errors) as [IntakeField, string][];
  const locked = pending || saved;

  useEffect(() => {
    if (attempts > 0) summary.current?.focus();
  }, [attempts]);

  function change(name: IntakeField, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    setServerErrors((current) => ({ ...current, [name]: undefined }));
  }

  function fail(result: Failure) {
    setFailure(result);
    setServerErrors(result.errors ?? {});
    setAttempts((count) => count + 1);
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

    saving.current = true;
    setFailure(null);
    submissionKey.current ??= crypto.randomUUID();
    const request = { submissionKey: submissionKey.current, values: visibleValues(values) };
    startSaving(async () => {
      let result: CreateResult;
      try {
        result = await createProposal(request);
      } catch {
        result = { ok: false, message: "The connection was lost, so we could not confirm that this was saved. Your text is still here. Save again: this will not create a second proposal." };
      }
      if (result.ok) {
        // Stay locked until the dashboard replaces this page.
        setSaved(true);
        router.push(`/dashboard?created=${result.proposalId}`);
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
  const toSubmit = "Needed before submission";

  return (
    <form onSubmit={submit} method="post" noValidate className="mt-6 space-y-6">
      {failure && (
        <div ref={summary} tabIndex={-1} role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
          <p className="font-medium">{failure.message}</p>
          {failure.needsSignIn && <p className="mt-1"><a href="/login" target="_blank" rel="noopener" className="underline">Sign in using a new tab</a></p>}
          {errorList.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {errorList.map(([name, message]) => message && <li key={name}><a href={`#${name}`} className="underline">{message}</a></li>)}
            </ul>
          )}
        </div>
      )}

      <Section title="Client and call">
        <div className="grid gap-5 sm:grid-cols-2">
          {text("client_name", "The person you spoke to.", { needed: toSave })}
          {text("company_name", "Their company or organisation.", { needed: toSave })}
          {text("client_email", "Where the approved proposal will be sent.", { needed: toSubmit, type: "email" })}
          {text("date_of_call", "Today or earlier.", { needed: toSubmit, type: "date", warning: check.warnings.date_of_call })}
        </div>
        <div>
          <p className="font-medium">Salesperson</p>
          <p>{salespersonName} <span className="text-sm text-stone-600">(taken from your account)</span></p>
        </div>
      </Section>

      <Section title="What the client needs">
        {text("client_needs_summary", "The problem they want to solve, in their own terms where possible.", { needed: toSubmit, rows: 5 })}
        {text("project_scope", "What they want built or delivered, and anything that is not included.", { needed: toSubmit, rows: 5 })}
        {text("goals_and_objectives", "The results they want, such as fewer errors or faster orders.", { needed: toSubmit, rows: 4 })}
        {text("recommended_services", "The services or deliverables you suggest.", { needed: toSubmit, rows: 4 })}
      </Section>

      <Section title="Timeline and price" note="Record only what was discussed. Anything left blank stays marked as unknown, and nothing is filled in for you.">
        {text("proposed_timeline", "For example: 8 weeks, starting in February.", { needed: toSubmit })}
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
            <Amount name="price_min" label={values.price_type === "fixed" ? "Amount" : "Lowest price"} values={values} errors={errors} locked={locked} change={change} />
            {values.price_type === "range" && <Amount name="price_max" label="Highest price" values={values} errors={errors} locked={locked} change={change} />}
          </div>
        )}
        {text("pricing_note", "Optional. For example: the client will confirm the budget on Friday.", { rows: 2 })}
      </Section>

      <div className="flex flex-wrap items-center gap-4 border-t border-stone-200 pt-5">
        <button disabled={!ready || locked} className="rounded-md bg-teal-800 px-5 py-2.5 font-medium text-white hover:bg-teal-900 disabled:opacity-60">
          {locked ? "Saving…" : "Save draft"}
        </button>
        <Link href="/dashboard" className="rounded-md px-3 py-2.5 text-teal-900 underline">Cancel</Link>
        <p className="basis-full text-sm text-stone-600">
          Saving a draft keeps it private to you. It does not submit the proposal for approval or send anything to the client.
        </p>
      </div>
    </form>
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

function Amount({ name, label, values, errors, locked, change }: {
  name: "price_min" | "price_max"; label: string; values: Values; errors: FieldMessages; locked: boolean; change: (name: IntakeField, value: string) => void;
}) {
  const amount = parseMoney(values[name]);
  const currency = currencies.find((code) => code === values.currency);
  return (
    <div>
      <label htmlFor={name} className="font-medium">{label}</label>
      <p id={`${name}-hint`} className="mb-1.5 text-sm text-stone-600">Such as 5,000,000 or 1250.50.</p>
      <input id={name} name={name} inputMode="decimal" autoComplete="off" value={values[name]} disabled={locked} aria-invalid={Boolean(errors[name])}
        aria-describedby={`${name}-hint ${name}-result`} onChange={(event) => change(name, event.target.value)}
        className={`${boxClass} ${errors[name] ? "border-red-700" : "border-stone-400"}`} />
      <p id={`${name}-result`} className={`mt-1 text-sm ${errors[name] ? "text-red-800" : "text-stone-600"}`}>
        {errors[name] ?? (amount.ok && currency ? `Will be saved as ${formatMoney(amount.minor, currency)}` : "")}
      </p>
    </div>
  );
}

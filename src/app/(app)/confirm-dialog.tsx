"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  title: string; confirm: string; busy: boolean; onConfirm: () => void; onCancel: () => void; children: ReactNode;
  /** While the action runs. */
  working?: string;
};

/**
 * The last look before something that matters. Nothing has happened while it is open, and Cancel,
 * the Escape key and closing the page all leave everything as it was. It starts on Cancel, so a
 * stray Enter confirms nothing.
 */
export function ConfirmDialog({ title, confirm, working = "Working…", busy, onConfirm, onCancel, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    if (element && !element.open) element.showModal();
    cancel.current?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby={heading} onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      // A browser can close it without asking, for example on a second Escape.
      onClose={() => { if (dialog.current && !dialog.current.open && !busy) onCancel(); }}
      className="m-auto max-h-[90vh] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-stone-300 bg-white p-5 text-stone-900 backdrop:bg-stone-900/50 sm:p-6">
      <h2 id={heading} className="text-lg font-semibold wrap-anywhere">{title}</h2>
      <div className="mt-3 space-y-3">{children}</div>
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={onConfirm} className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900 disabled:opacity-50">{busy ? working : confirm}</button>
        <button ref={cancel} type="button" disabled={busy} onClick={onCancel} className="rounded-md border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100 disabled:opacity-50">Cancel</button>
      </div>
    </dialog>
  );
}

/** Names and values in two columns, or one on a narrow screen. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
      {rows.map(([name, value]) => (
        <div key={name} className="contents"><dt className="font-medium">{name}</dt><dd className="whitespace-pre-wrap wrap-anywhere">{value}</dd></div>
      ))}
    </dl>
  );
}

export function FactList({ title, items, none }: { title: string; items: string[]; none: string }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      {items.length === 0 ? <p className="text-sm text-stone-600">{none}</p>
        : <ul className="mt-1 list-disc space-y-1 pl-5 text-sm wrap-anywhere">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>}
    </div>
  );
}

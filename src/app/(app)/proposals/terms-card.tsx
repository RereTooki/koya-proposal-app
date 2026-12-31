import type { ReactNode } from "react";
import type { Term } from "@/lib/generation/sections";
import { formatMoney, type Currency } from "@/lib/intake/money";

function describeValue({ id, value }: Term): string {
  if (id !== "price") return String(value.text);
  const { currency, min_minor, max_minor } = value as { currency: Currency; min_minor: number; max_minor: number };
  const show = (minor: number) => formatMoney(minor, currency);
  return `${min_minor === max_minor ? show(min_minor) : `${show(min_minor)} to ${show(max_minor)}`} (${currency})`;
}

type Props = { terms: Term[]; tools?: (term: Term, name: string) => ReactNode };

/** The recorded price and timeline, and whether each is confirmed in this version. */
export function TermsCard({ terms, tools }: Props) {
  return (
    <section aria-labelledby="terms" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="terms" className="text-lg font-semibold">Price and timeline</h2>
      {tools && <p className="mt-1 text-sm text-stone-600">Confirm each one only when it is what was agreed. Changing the value later removes its confirmation.</p>}
      <dl className="mt-3 divide-y divide-stone-100">
        {(["price", "timeline"] as const).map((id) => {
          const term = terms.find((item) => item.id === id);
          const confirmed = term?.status === "confirmed";
          return (
            <div key={id} data-term={id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <dt className="font-medium">{id === "price" ? "Price" : "Timeline"}</dt>
                <dd className="wrap-anywhere">{term ? describeValue(term) : "Not recorded"}</dd>
                <dd className={`text-sm font-medium ${confirmed ? "text-teal-900" : "text-amber-900"}`}>{confirmed ? "Confirmed" : "Not confirmed"}</dd>
              </div>
              {term && tools?.(term, id)}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

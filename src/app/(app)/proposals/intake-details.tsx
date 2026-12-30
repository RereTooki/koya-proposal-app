import { formatDate } from "@/lib/format";
import { describePricing, type StoredIntake } from "@/lib/intake/stored";
import { labels } from "@/lib/intake/validate";

/** The saved details of one version, read-only. */
export function IntakeDetails({ intake }: { intake: StoredIntake }) {
  const short: [string, string | null][] = [
    [labels.client_name, intake.client_name],
    [labels.company_name, intake.company_name],
    [labels.client_email, intake.client_email],
    [labels.date_of_call, intake.date_of_call && formatDate(intake.date_of_call)],
    ["Salesperson", intake.salesperson_name],
    [labels.proposed_timeline, intake.proposed_timeline],
    [labels.price_type, describePricing(intake.estimated_pricing)],
    ...(intake.estimated_pricing.note ? [[labels.pricing_note, intake.estimated_pricing.note] as [string, string]] : []),
  ];
  const long = (["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"] as const).map((name) => [labels[name], intake[name]] as const);
  return (
    <section aria-label="Proposal details" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <dl className="grid gap-5 sm:grid-cols-2">
        {short.map(([label, value]) => <Detail key={label} label={label} value={value} />)}
        {long.map(([label, value]) => <Detail key={label} label={label} value={value} wide />)}
      </dl>
    </section>
  );
}

function Detail({ label, value, wide }: { label: string; value: string | null; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <dt className="text-sm text-stone-600">{label}</dt>
      <dd className={`mt-0.5 whitespace-pre-wrap wrap-anywhere ${value ? "" : "text-stone-500 italic"}`}>{value || "Not recorded yet"}</dd>
    </div>
  );
}

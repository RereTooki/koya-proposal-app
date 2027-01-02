import { formatDateTime } from "@/lib/format";
import { sectionTitle } from "@/lib/generation/visible";
import { createUserClient } from "@/lib/supabase/server";

const results: Record<string, string> = { running: "In progress", succeeded: "Saved", failed: "Failed", expired: "Interrupted", discarded: "Discarded" };
const checkResults: Record<string, string> = { running: "In progress", accept: "Accepted", clarify: "More detail needed", reject: "No clear requirement", failed: "Could not be checked", expired: "Interrupted" };
// Cost is stored in millionths of a dollar. Unknown is not the same as nothing.
const dollars = (micros: number | null, places = 4) => (micros === null ? "Unknown" : `$${(micros / 1_000_000).toFixed(places)}`);
const count = (value: number | null) => (value === null ? "unknown" : value.toLocaleString("en-GB"));

/** What each generation of this proposal used. Row-level security shows the rows to the owner only. */
export async function GenerationUsage({ id }: { id: string }) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("generation_runs")
    .select("id, status, target_section, model, input_tokens, output_tokens, cost_micros, elapsed_ms, created_at")
    .eq("proposal_id", id).order("created_at", { ascending: false }).limit(20);
  // Kept in its own table and listed on its own, so that the two costs are never mixed.
  const checks = await supabase.from("input_screenings").select("id, status, model, input_tokens, output_tokens, cost_micros, elapsed_ms, created_at")
    .eq("proposal_id", id).order("created_at", { ascending: false }).limit(20);
  if (error || checks.error) return <p className="text-sm text-stone-600">Generation usage could not be loaded.</p>;
  if (data.length === 0 && checks.data.length === 0) return null;
  return (
    <details className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <summary className="cursor-pointer text-lg font-semibold">Generation usage</summary>
      <p className="mt-2 text-sm text-stone-600">Costs are estimates from the number of tokens and the published price.</p>
      <ul className="mt-2 divide-y divide-stone-100">
        {data.map((run) => (
          <li key={run.id} className="py-2.5 text-sm wrap-anywhere">
            <p className="font-medium">{run.target_section ? sectionTitle(run.target_section) : "Whole proposal"}: {results[run.status] ?? run.status}</p>
            <p>Input tokens: {count(run.input_tokens)}. Output tokens: {count(run.output_tokens)}. Estimated cost: {dollars(run.cost_micros)}.</p>
            <p className="text-stone-600">{run.model}, {run.elapsed_ms === null ? "time unknown" : `${(run.elapsed_ms / 1000).toFixed(1)} seconds`}, {formatDateTime(run.created_at)}</p>
          </li>
        ))}
      </ul>
      {checks.data.length > 0 && (
        <>
          <h3 className="mt-3 font-semibold">Checks of the call details</h3>
          <ul className="mt-1 divide-y divide-stone-100">
            {checks.data.map((check) => (
              <li key={check.id} className="py-2.5 text-sm wrap-anywhere">
                <p className="font-medium">{checkResults[check.status] ?? check.status}</p>
                <p>Input tokens: {count(check.input_tokens)}. Output tokens: {count(check.output_tokens)}. Estimated cost: {dollars(check.cost_micros, 6)}.</p>
                <p className="text-stone-600">{check.model}, {check.elapsed_ms === null ? "time unknown" : `${(check.elapsed_ms / 1000).toFixed(1)} seconds`}, {formatDateTime(check.created_at)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

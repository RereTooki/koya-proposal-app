import { formatDateTime } from "@/lib/format";
import { sectionTitle } from "@/lib/generation/visible";
import { createUserClient } from "@/lib/supabase/server";

const results: Record<string, string> = { running: "In progress", succeeded: "Saved", failed: "Failed", expired: "Interrupted", discarded: "Discarded" };
// Cost is stored in millionths of a dollar. Unknown is not the same as nothing.
const dollars = (micros: number | null) => (micros === null ? "Unknown" : `$${(micros / 1_000_000).toFixed(4)}`);
const count = (value: number | null) => (value === null ? "unknown" : value.toLocaleString("en-GB"));

/** What each generation of this proposal used. Row-level security shows the rows to the owner only. */
export async function GenerationUsage({ id }: { id: string }) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("generation_runs")
    .select("id, status, target_section, model, input_tokens, output_tokens, cost_micros, elapsed_ms, created_at")
    .eq("proposal_id", id).order("created_at", { ascending: false }).limit(20);
  if (error) return <p className="text-sm text-stone-600">Generation usage could not be loaded.</p>;
  if (data.length === 0) return null;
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
    </details>
  );
}

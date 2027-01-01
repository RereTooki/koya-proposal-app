import Link from "next/link";
import { z } from "zod";
import { dashboardHref, type Query } from "@/lib/dashboard";
import { formatDateTime, statusNames } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";
import { log } from "@/lib/log";

const shared = { proposal_id: z.uuid(), company_name: z.string(), client_name: z.string(), status: z.string() };
const ownRow = z.object({ id: z.uuid(), company_name: z.string(), client_name: z.string(), status: z.string(), current_version: z.number(), updated_at: z.string() })
  .transform((row) => ({ key: row.id, proposal: row.id, company: row.company_name, client: row.client_name, status: row.status, version: row.current_version, date: row.updated_at, salesperson: null as string | null }));
const submissionRow = z.object({ ...shared, request_id: z.uuid(), version_number: z.number(), submitted_at: z.string(), salesperson: z.string() })
  .transform((row) => ({ key: row.request_id, proposal: row.proposal_id, company: row.company_name, client: row.client_name, status: row.status, version: row.version_number, date: row.submitted_at, salesperson: row.salesperson as string | null }));
const found = <T extends z.ZodType>(row: T) => z.object({ total: z.number(), page: z.number(), size: z.number(), rows: z.array(row) });

/**
 * One database request for one screen. The search text travels in its body, and row-level
 * security decides what it can find.
 */
async function search(isApprover: boolean, { search, status, page }: Query) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .rpc(isApprover ? "search_submissions" : "search_my_proposals", { p_search: search, p_status: status, p_page: page })
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) {
    log("error", "dashboard.search_failed", { code: error.code || "no_response" });
    throw new Error("Could not load the dashboard");
  }
  return found(isApprover ? submissionRow : ownRow).parse(data);
}

const columns = "px-4 py-3 max-md:block max-md:py-1 max-md:data-label:before:mr-2 max-md:data-label:before:text-stone-600 max-md:data-label:before:content-[attr(data-label)]";

export async function Results({ isApprover, query }: { isApprover: boolean; query: Query }) {
  const { total, page, size, rows } = await search(isApprover, query);
  const pages = Math.max(1, Math.ceil(total / size));
  const filtered = Boolean(query.search || query.status);

  if (total === 0) {
    return (
      <div className="mt-6 rounded-md border border-stone-200 bg-white px-4 py-8 text-center">
        {filtered ? (
          <>
            <p id="result-count" className="font-medium">{isApprover ? "No submissions match." : "No proposals match."}</p>
            <p className="mt-1 text-stone-600">Try fewer words, or another status.</p>
            <Link href="/dashboard" className="mt-3 inline-block text-teal-900 underline">Clear search and filters</Link>
          </>
        ) : (
          <p id="result-count" className="text-stone-600">{isApprover ? "No proposals have been submitted for approval." : "You have no proposals yet. Use New proposal to record your first call."}</p>
        )}
      </div>
    );
  }

  const dateName = isApprover ? "Submitted" : "Updated";
  const noun = isApprover ? (total === 1 ? "submission" : "submissions") : total === 1 ? "proposal" : "proposals";
  return (
    <>
      <p id="result-count" className="mt-6 text-sm text-stone-600">
        {total} {filtered && "matching "}{noun}{pages > 1 && `, showing ${(page - 1) * size + 1} to ${(page - 1) * size + rows.length}`}
      </p>
      <div className="mt-2 rounded-md border border-stone-200 bg-white">
        <table className="w-full text-left text-sm max-md:block">
          <thead className="border-b border-stone-200 bg-stone-100 max-md:sr-only">
            <tr>{["Company", "Client", ...(isApprover ? ["Salesperson"] : []), "Status", "Version", dateName, "History"].map((name) => <th key={name} scope="col" className="px-4 py-3 font-medium">{name}</th>)}</tr>
          </thead>
          <tbody className="max-md:block">
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-stone-100 last:border-0 max-md:block max-md:py-2">
                <td className={`${columns} font-medium wrap-anywhere`}>
                  <Link id={`row-${row.key}`} href={`/proposals/${row.proposal}${isApprover ? `?version=${row.version}` : ""}`} className="text-teal-900 underline">{row.company}</Link>
                </td>
                <td data-label="Client" className={`${columns} wrap-anywhere`}>{row.client}</td>
                {isApprover && <td data-label="Salesperson" className={columns}>{row.salesperson}</td>}
                <td data-label="Status" className={columns}>{statusNames[row.status] ?? row.status}</td>
                <td data-label="Version" className={columns}>{row.version}</td>
                <td data-label={dateName} className={columns}>{formatDateTime(row.date)}</td>
                <td className={columns}>
                  <Link href={`/proposals/${row.proposal}/versions`} aria-describedby={`row-${row.key}`} className="text-teal-900 underline">History</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3 text-sm">
          <PageLink label="Previous" href={page > 1 ? dashboardHref({ ...query, page: page - 1 }) : null} />
          <span>Page {page} of {pages}</span>
          <PageLink label="Next" href={page < pages ? dashboardHref({ ...query, page: page + 1 }) : null} />
        </nav>
      )}
    </>
  );
}

function PageLink({ label, href }: { label: string; href: string | null }) {
  const style = "rounded-md border border-stone-300 px-4 py-2";
  return href
    ? <Link href={href} className={`${style} bg-white hover:bg-stone-100`}>{label}</Link>
    : <span aria-disabled="true" className={`${style} text-stone-400`}>{label}</span>;
}

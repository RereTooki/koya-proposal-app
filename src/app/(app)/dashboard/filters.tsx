import Form from "next/form";
import Link from "next/link";
import { dashboardHref, MAX_SEARCH, type Query } from "@/lib/dashboard";
import { statusNames } from "@/lib/format";

/** Search and status. Both live in the address, so Back and refresh keep them. */
export function Filters({ isApprover, query, statuses }: { isApprover: boolean; query: Query; statuses: readonly string[] }) {
  const label = isApprover ? "Search by company, client or salesperson" : "Search by company or client";
  return (
    <div className="mt-6 space-y-3">
      <Form action="/dashboard" role="search" className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 grow sm:max-w-md">
          <label htmlFor="q" className="block text-sm font-medium">{label}</label>
          {/* The key refills the box when the address changes, for example after Clear. */}
          <input key={query.search} id="q" name="q" type="search" defaultValue={query.search} maxLength={MAX_SEARCH}
            className="mt-1 w-full rounded-md border border-stone-400 bg-white px-3 py-2" />
        </div>
        {query.status && <input type="hidden" name="status" value={query.status} />}
        <button className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">Search</button>
        {(query.search || query.status) && <Link href="/dashboard" className="px-2 py-2 text-sm text-teal-900 underline">Clear</Link>}
      </Form>
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        {[null, ...statuses].map((status) => (
          <Link key={status ?? "all"} href={dashboardHref({ search: query.search, status })} aria-current={status === query.status ? "true" : undefined}
            className="rounded-full border border-stone-300 bg-white px-3 py-1 hover:bg-stone-100 aria-[current=true]:border-teal-800 aria-[current=true]:bg-teal-800 aria-[current=true]:text-white">
            {status === null ? "All" : statusNames[status]}
          </Link>
        ))}
      </nav>
    </div>
  );
}

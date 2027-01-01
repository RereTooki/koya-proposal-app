/** The search, filter and page of a dashboard, as kept in its address. */
export type Query = { search: string; status: string | null; page: number };

export const MAX_SEARCH = 100;
export const ownStatuses = ["draft", "needs_clarification", "ready_for_review", "pending_approval", "approved", "rejected", "approval_withdrawn"] as const;
export const submissionStatuses = ["pending", "approved", "rejected", "superseded", "withdrawn"] as const;

type Raw = { q?: string | string[]; status?: string | string[]; page?: string | string[] };
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** Addresses can be typed by hand, so anything unexpected becomes the plain default. */
export function readQuery(raw: Raw, statuses: readonly string[]): Query {
  const search = first(raw.q).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, MAX_SEARCH);
  const status = statuses.includes(first(raw.status)) ? first(raw.status) : null;
  const page = /^[1-9]\d{0,5}$/.test(first(raw.page)) ? Number(first(raw.page)) : 1;
  return { search, status, page };
}

/** The dashboard address for a query. The page is left out unless given, so a new search starts at page 1. */
export function dashboardHref({ search, status, page }: Partial<Query>): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (status) params.set("status", status);
  if (page && page > 1) params.set("page", String(page));
  return params.size ? `/dashboard?${params}` : "/dashboard";
}

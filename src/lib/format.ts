export const statusNames: Record<string, string> = {
  draft: "Draft",
  needs_clarification: "Needs clarification",
  ready_for_review: "Ready for review",
  pending_approval: "Pending approval",
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
  // The same thing seen from the proposal and from its submission.
  approval_withdrawn: "Approval withdrawn",
  withdrawn: "Approval withdrawn",
  // A submission that the owner replaced with a newer edit. It can no longer be decided.
  superseded: "Superseded",
};

/** A moment in time, shown in Lagos time wherever the server or browser is. */
export const formatDateTime = (value: string | number) =>
  new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" });

/** A YYYY-MM-DD calendar date, such as 20 December 2026. */
export const formatDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", dateStyle: "long" });

import { readStoredIntake } from "@/lib/intake/stored";
import { partName } from "@/lib/generation/visible";
import { labels, type IntakeField } from "@/lib/intake/validate";

const changeNames: Record<string, string> = {
  intake: "call details edited", manual_edit: "text edited", generation: "text generated", regeneration: "section regenerated", restore: "earlier version restored",
  confirmation: "price or timeline confirmation changed", flag_review: "flagged statement dismissed with a reason",
  checks_refresh: "checks on the details and files updated",
};

/** Why a version was saved, in words. */
export function describeChange(versionNumber: number, kind: string, restoredFrom?: number): string {
  if (versionNumber === 1) return "proposal created";
  if (restoredFrom) return `restored from version ${restoredFrom}`;
  return changeNames[kind] ?? "edited";
}

type Content = { intake: unknown; sections: unknown; commercial_terms: unknown; flags?: unknown };

const fields: [string, IntakeField[]][] = [
  [labels.client_name, ["client_name"]], [labels.company_name, ["company_name"]], [labels.client_email, ["client_email"]],
  [labels.date_of_call, ["date_of_call"]], [labels.client_needs_summary, ["client_needs_summary"]], [labels.project_scope, ["project_scope"]],
  [labels.goals_and_objectives, ["goals_and_objectives"]], [labels.recommended_services, ["recommended_services"]], [labels.proposed_timeline, ["proposed_timeline"]],
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The names of what differs from the version before. */
export function changedItems(before: Content, after: Content): string[] {
  const a = readStoredIntake(before.intake);
  const b = readStoredIntake(after.intake);
  const changed = fields.filter(([, names]) => names.some((name) => a[name as keyof typeof a] !== b[name as keyof typeof b])).map(([label]) => label);
  if (!same(a.estimated_pricing, b.estimated_pricing)) changed.push(labels.price_type);
  const [was, is] = [before.sections, after.sections].map((sections) => (sections ?? {}) as Record<string, string>) as [Record<string, string>, Record<string, string>];
  const parts = Object.keys(is).filter((part) => was[part] !== is[part]);
  if (!same(was, is)) changed.push(Object.keys(was).length === 0 || parts.length === 0 ? "Proposal text" : `Proposal text (${parts.map(partName).join(", ")})`);
  else if (Object.keys(is).length > 0 && !same(before.flags ?? [], after.flags ?? [])) changed.push("Statements to check");
  if (!same(before.commercial_terms, after.commercial_terms)) changed.push("Confirmation of price or timeline");
  return changed;
}

// What a person is shown before they submit or decide. Built on the server from the saved version.
import type { Flag } from "@/lib/generation/commitments";
import { partName } from "@/lib/generation/visible";
import { describePricing } from "@/lib/intake/stored";
import type { Intake } from "@/lib/intake/validate";
import { fieldName, isDetail } from "./details";

export type Summary = {
  client: string; company: string; email: string; version: number; price: string; timeline: string; scope: string;
  /** Unusual names, prices, timelines and dates, each with the explanation given for it. */
  warnings: string[];
  conflicts: string[];
  /** Commitments in the text that were flagged and then explained. */
  statements: string[];
  files: string[];
};

const ending = (flag: Flag) => (flag.status !== "dismissed" ? "Not settled."
  : flag.resolution === "form_corrected" ? "Settled by changing the form." : `Explanation from ${flag.dismissed_name ?? "the salesperson"}: “${flag.reason}”`);

export function summarise(version: number, intake: Intake, flags: Flag[], files: string[]): Summary {
  const details = flags.filter(isDetail);
  const scope = intake.project_scope;
  return {
    client: intake.client_name, company: intake.company_name, email: intake.client_email, version,
    price: describePricing(intake.estimated_pricing) ?? "Not recorded", timeline: intake.proposed_timeline || "Not recorded",
    scope: scope.length > 400 ? `${scope.slice(0, 400).trim()}…` : scope,
    warnings: details.filter(({ kind }) => kind !== "conflict" && kind !== "field_conflict").map((flag) => `${fieldName(flag.detail!.field)}: ${flag.text} ${ending(flag)}`),
    conflicts: details.filter(({ kind }) => kind === "conflict" || kind === "field_conflict").map((flag) => {
      const other = flag.detail!.other;
      if (other) return `${fieldName(flag.detail!.field)} and ${fieldName(other.field)}: ${flag.text} “${flag.detail!.form_value}” “${other.value}” ${ending(flag)}`;
      const names = flag.detail!.files?.map(({ filename }) => filename).join(", ");
      const values = flag.detail!.file_value ? ` Form: ${flag.detail!.form_value}. File: ${flag.detail!.file_value}.` : "";
      return `${fieldName(flag.detail!.field)} (${names}): ${flag.text}${values} ${ending(flag)}`;
    }),
    statements: flags.filter((flag) => !isDetail(flag) && flag.status === "dismissed").map((flag) => `${partName(flag.section)}: “${flag.text}”. ${ending(flag)}`),
    files,
  };
}

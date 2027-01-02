import type { Flag } from "@/lib/generation/commitments";
import { checkCallDate } from "@/lib/intake/dates";
import { nameProblem } from "@/lib/intake/names";
import { detailProblems } from "@/lib/intake/quality";
import { timelineProblem } from "@/lib/intake/timeline";
import { labels, type Intake, type IntakeField } from "@/lib/intake/validate";
import { looksLikeJunk } from "@/lib/intake/words";
import { findInstructions, instructionField, instructionMessage } from "@/lib/manipulation/detect";
import { partName } from "@/lib/generation/visible";
import { checksAreCurrent } from "./details";
import type { CheckFile } from "./conflicts";

/** Names and the timeline of details that were saved before these rules existed. */
export function savedProblems(intake: Intake, now = new Date()): { field: IntakeField; message: string }[] {
  const problems: { field: IntakeField; message: string | null | undefined }[] = [
    { field: "client_name", message: intake.client_name && nameProblem(intake.client_name, labels.client_name) },
    { field: "company_name", message: intake.company_name && nameProblem(intake.company_name, labels.company_name) },
    { field: "date_of_call", message: intake.date_of_call && checkCallDate(intake.date_of_call, now).error },
    { field: "proposed_timeline", message: timelineProblem(intake.proposed_timeline) },
  ];
  return [...problems.flatMap(({ field, message }) => (message ? [{ field, message }] : [])), ...detailProblems(intake)];
}

/** Everything the server checks again at the moment of submission. Null means it may go to the database, which has its own checks. */
export function submissionProblem(saved: { intake: Intake; sections: Record<string, string>; flags: Flag[] }, files: CheckFile[], now = new Date()): string | null {
  const [problem] = savedProblems(saved.intake, now);
  if (problem) return `${labels[problem.field]}: ${problem.message} Nothing was submitted.`;
  const [aimed] = findInstructions(saved.intake);
  if (aimed) return `${instructionField(aimed.field)}: ${instructionMessage(aimed)} Nothing was submitted.`;
  const junk = Object.entries(saved.sections).find(([part, text]) => part !== "timeline" && part !== "pricing" && looksLikeJunk(text));
  if (junk) return `${partName(junk[0])} appears repetitive or incomplete. Correct it first. Nothing was submitted.`;
  if (!checksAreCurrent(saved.intake, files, saved.flags, now)) return "The checks on the call details and supporting files are out of date. Update them on this page, then review the result. Nothing was submitted.";
  return null;
}

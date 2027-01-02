// The checks on the call details and files, as flags on a version. They use the same list as the
// checks on the text, so the same rules hold: an open one blocks submission, a written reason is
// kept with the person and the time, and every version keeps its own.
import type { Flag } from "@/lib/generation/commitments";
import { hashText } from "@/lib/generation/sections";
import { comparable, documentName, quoteExists, type Document, type Evidence } from "@/lib/generation/sources";
import { formatMoney } from "@/lib/intake/money";
import type { NarrativeField } from "@/lib/intake/quality";
import { labels, type Intake } from "@/lib/intake/validate";
import { detailWarnings, priceValue } from "@/lib/intake/warnings";
import { findFileConflicts, type CheckFile } from "./conflicts";
import { findContradictions, type Contradiction } from "./field-conflicts";

export const isDetail = (flag: Flag) => flag.section === "details";
/** A record that the form was changed to agree with a file. It is history, not something to settle. */
export const isCorrection = (flag: Flag) => flag.resolution === "form_corrected";
/** Two fields of the form that contradict each other. Generation waits for these, as well as submission. */
export const isFieldConflict = (flag: Flag) => flag.kind === "field_conflict";
export const openFieldConflicts = (flags: Flag[]) => flags.filter((flag) => isFieldConflict(flag) && flag.status !== "dismissed");
const isFromClaude = (flag: Flag) => flag.detail?.source === "claude";

const narrative = ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"] as const;

/** What the form says about a field, exactly. Any change to it ends an explanation that was given for it. */
function formText(intake: Intake, field: string): string {
  if (field === "price") return priceValue(intake.estimated_pricing);
  if (field === "pricing_note") return intake.estimated_pricing.note;
  if (field === "other") return JSON.stringify(narrative.map((name) => intake[name]));
  return String(intake[field as Exclude<keyof Intake, "estimated_pricing">] ?? "");
}
const shownValue = (intake: Intake, field: string) => {
  const { currency, min_minor, max_minor } = intake.estimated_pricing;
  if (field !== "price") return field === "other" ? "" : formText(intake, field);
  if (!currency || min_minor === null || max_minor === null) return "no complete price";
  return min_minor === max_minor ? formatMoney(min_minor, currency) : `${formatMoney(min_minor, currency)} to ${formatMoney(max_minor, currency)}`;
};
const idOf = (...parts: unknown[]) => `details-${hashText(JSON.stringify(parts)).slice(0, 20)}`;
export const fieldName = (field: string) => (field === "price" ? "Price" : field === "other" ? "Call details" : labels[field as keyof typeof labels] ?? field);

/** A contradiction as it was found, by the rules or by the model, named after the exact words of both fields. */
export type FoundContradiction = Omit<Contradiction, "message"> & { id: string; message?: string; source: "rule" | "claude" };
const noticed: Record<Contradiction["kind"], string> = {
  quantity: "These two fields seem to give different numbers for the same thing.", location: "These two fields seem to give different places for the same thing.",
  service: "These two fields seem to ask for different work.", exclusion: "One of these fields seems to leave out what the other asks for.", deliverable: "These two fields seem to describe different deliverables.",
};
/** Changes with any character of either field, so that an explanation never outlives the words it was about. */
export const nameContradiction = (details: Pick<Intake, NarrativeField>, found: Omit<Contradiction, "message"> & { message?: string }, source: "rule" | "claude"): FoundContradiction => ({
  ...found, source, id: idOf("field_conflict", source, found.kind, found.a, found.b, details[found.a.field], details[found.b.field]),
});
export const ruleContradictions = (details: Pick<Intake, NarrativeField>) => findContradictions(details).map((found) => nameContradiction(details, found, "rule"));
export const contradictionFlags = (intake: Pick<Intake, NarrativeField>, found: FoundContradiction[]): Flag[] => found.map(({ id, kind, a, b, message, source }) => ({
  id, kind: "field_conflict", section: "details", text: message ?? noticed[kind], blocking: true, status: "open",
  detail: { source, field: a.field, rule: kind, form_value: a.text, form_hash: hashText(intake[a.field]), other: { field: b.field, value: b.text, hash: hashText(intake[b.field]) } },
}));

/** What the rules find in these details and files now. Nothing here has been settled yet. */
export function ruleFlags(intake: Intake, files: CheckFile[], now = new Date()): Flag[] {
  const warnings = detailWarnings(intake, now).map(({ kind, field, rule, value, message }): Flag => ({
    id: idOf(kind, field, rule, value), kind, section: "details", text: message, blocking: true, status: "open",
    detail: { source: "rule", field, rule, form_value: field === "price" || field === "pricing_note" ? shownValue(intake, "price") : rule.startsWith("scope_") ? intake.proposed_timeline : value, form_hash: hashText(value) },
  }));
  const conflicts = findFileConflicts(intake, files, now).map(({ field, file, formValue, fileValue, excerpt, message }): Flag => ({
    id: idOf("conflict", field, formText(intake, field), formValue, file.hash, fileValue, excerpt), kind: "conflict", section: "details", text: message, blocking: true, status: "open",
    detail: {
      source: "rule", field, rule: "file_conflict", form_value: formValue, form_hash: hashText(formText(intake, field)),
      file_value: fileValue, excerpt, files: [{ id: file.id, filename: file.filename, hash: file.hash }],
    },
  }));
  return [...new Map([...warnings, ...contradictionFlags(intake, ruleContradictions(intake)), ...conflicts].map((flag) => [flag.id, flag])).values()];
}

/** Disagreements that Claude reported while writing. Its words are shown as a report, never as a fact. */
export function claudeFlags(evidence: Evidence, documents: (Document & { hash: string })[], intake: Intake): Flag[] {
  const byName = new Map(documents.map((document, index) => [documentName(index), document]));
  const flags = evidence.conflicts.flatMap(({ details, documents: names, field, call_detail, quote }): Flag[] => {
    const named = [...new Set(names)].flatMap((name) => byName.get(name) ?? []);
    if (named.length === 0) return [];
    // A quotation counts only if it is in one of the files, and the form's words only if they are in the form.
    const quoted = named.find(({ text }) => quoteExists(quote, text));
    const form = formText(intake, field);
    const files = named.map(({ id, filename, hash }) => ({ id, filename, hash }));
    return [{
      id: idOf("claude", field, form, files.map(({ hash }) => hash).sort(), quoted ? comparable(quote) : comparable(details)),
      kind: "conflict", section: "details", text: details || "A file and the call details disagree.", blocking: true, status: "open",
      detail: {
        source: "claude", field, rule: "reported_conflict", form_hash: hashText(form), files,
        form_value: call_detail && comparable(form).includes(comparable(call_detail)) ? call_detail : "",
        ...(quoted && { excerpt: quote.slice(0, 220), quoted_from: quoted.filename }),
      },
    }];
  });
  return [...new Map(flags.map((flag) => [flag.id, flag])).values()];
}

type Settle = {
  intake: Intake; files: CheckFile[]; earlier: Flag[]; now?: Date;
  /** What Claude reported in this run. Left out when Claude was not asked about the whole proposal. */
  reported?: Flag[]; wholeProposal?: boolean;
};

/**
 * The checks as they stand for these details and files, keeping what a person already settled.
 *
 * Each check is named after the exact values it is about. So an explanation stays only while the
 * form value, the file and the words in the file are all the same, and a change brings the check
 * back open. A disagreement that Claude reported stays until a person settles it, because its
 * silence in a later run does not show that the disagreement is gone.
 */
export function settleDetails({ intake, files, earlier, now, reported = [], wholeProposal = false }: Settle): Flag[] {
  const old = earlier.filter(isDetail);
  const present = new Set(files.map(({ hash }) => hash));
  const inUse = (flag: Flag) => (flag.detail?.files ?? []).some(({ hash }) => present.has(hash));

  const kept = old.filter((flag) => isFromClaude(flag) && !isCorrection(flag) && inUse(flag)).flatMap((flag): Flag[] => {
    const form = formText(intake, flag.detail!.field);
    if (hashText(form) === flag.detail!.form_hash) return flag.detail!.form_changed && wholeProposal ? [] : [flag];
    // The form was edited since. That may have settled it or not, so a person decides again.
    return [{
      id: idOf("claude-again", flag.id, form), kind: flag.kind, section: flag.section, text: flag.text, blocking: true, status: "open",
      detail: { ...flag.detail!, form_hash: hashText(form), form_value: "", form_changed: true },
    }];
  });
  // A contradiction that the model found stands while both fields hold the same words. New words are examined again.
  const contradictions = old.filter((flag) => isFromClaude(flag) && isFieldConflict(flag)
    && hashText(formText(intake, flag.detail!.field)) === flag.detail!.form_hash && hashText(formText(intake, flag.detail!.other!.field)) === flag.detail!.other!.hash);
  const corrections = old.filter((flag) => isCorrection(flag) && inUse(flag) && hashText(formText(intake, flag.detail!.field)) === flag.detail!.form_hash);

  const settled = new Map(old.map((flag) => [flag.id, flag]));
  const all = [...ruleFlags(intake, files, now), ...kept, ...contradictions, ...reported, ...corrections];
  return [...new Map(all.map((flag) => [flag.id, settled.get(flag.id) ?? flag])).values()];
}

/** Records each disagreement that an edit of the form put right, so that the approver can see how it ended. */
export function recordCorrections(earlier: Flag[], now: Flag[], before: Intake, after: Intake, files: CheckFile[], person: { id: string; full_name: string }, at = new Date()): Flag[] {
  const present = new Set(files.map(({ hash }) => hash));
  const same = (a: Flag, b: Flag) => a.detail!.field === b.detail!.field && a.detail!.files?.[0]?.hash === b.detail!.files?.[0]?.hash;
  const fixed = earlier.filter((flag) => isDetail(flag) && flag.kind === "conflict" && !isCorrection(flag) && !isFromClaude(flag)
    && formText(before, flag.detail!.field) !== formText(after, flag.detail!.field)
    && flag.detail!.files?.some(({ hash }) => present.has(hash))
    && !now.some((item) => item.kind === "conflict" && !isCorrection(item) && same(item, flag)));
  return fixed.map((flag) => ({
    ...flag, id: idOf("corrected", flag.id, formText(after, flag.detail!.field)), blocking: false, status: "dismissed", resolution: "form_corrected",
    reason: `The form was changed, and this check no longer finds a difference. It was: ${flag.detail!.form_value}`.slice(0, 900),
    dismissed_at: at.toISOString(), dismissed_by: person.id, dismissed_name: person.full_name,
    detail: { ...flag.detail!, form_hash: hashText(formText(after, flag.detail!.field)) },
  }));
}

/** True when the checks saved with a version are the ones that its details and files call for today. */
export function checksAreCurrent(intake: Intake, files: CheckFile[], saved: Flag[], now?: Date, reported: Flag[] = []): boolean {
  const ids = (flags: Flag[]) => flags.filter((flag) => isDetail(flag) && !isCorrection(flag)).map(({ id }) => id).sort().join();
  return ids(settleDetails({ intake, files, earlier: saved, now, reported })) === ids(saved);
}

import type { ReactNode } from "react";
import { fieldName, isCorrection, isDetail, isFieldConflict } from "@/lib/checks/details";
import { formatDateTime } from "@/lib/format";
import type { Flag } from "@/lib/generation/commitments";

type Props = {
  flags: Flag[];
  /** The owner's controls for one open check. Left out wherever the version is read-only. */
  tools?: (flag: Flag) => ReactNode;
  /** Shown above the list, for example that the checks are out of date. */
  children?: ReactNode;
};

/** Disagreements with the supporting files, and anything unusual in the call details. */
export function ChecksCard({ flags, tools, children }: Props) {
  const details = flags.filter(isDetail);
  if (details.length === 0 && !children) return null;
  const open = details.filter((flag) => flag.status !== "dismissed");
  const settled = details.filter((flag) => flag.status === "dismissed");
  return (
    <section aria-labelledby="checks-heading" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="checks-heading" className="text-lg font-semibold">Checks on the details and files</h2>
      <p className="mt-1 text-sm text-stone-600">These are automatic comparisons. They can miss a disagreement, so the files must still be read and compared by a person.</p>
      {children}
      {open.length > 0 && (
        <ul aria-label="Checks to settle" className="mt-3 space-y-3">
          {open.map((flag) => (
            <li key={flag.id} className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 wrap-anywhere">
              <Check flag={flag} />
              <p className="mt-1 font-medium">{isFieldConflict(flag) ? "Blocks generation and submission until it is settled." : "Blocks submission until it is settled."}</p>
              {tools?.(flag)}
            </li>
          ))}
        </ul>
      )}
      {settled.length > 0 && (
        <ul aria-label="Settled checks" className="mt-3 space-y-3">
          {settled.map((flag) => (
            <li key={flag.id} className="rounded-md border border-stone-300 bg-stone-50 px-4 py-3 text-sm wrap-anywhere">
              <Check flag={flag} />
              <p className="mt-1">
                <strong>{isCorrection(flag) ? "The form was changed." : flag.kind === "conflict" ? "The form value was kept." : "Explained."}</strong>{" "}
                <span className="whitespace-pre-wrap">{flag.reason}</span>
              </p>
              <p className="text-stone-600">{flag.dismissed_name ?? "Unknown user"}{flag.dismissed_at && `, ${formatDateTime(flag.dismissed_at)}`}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Check({ flag }: { flag: Flag }) {
  const { field, form_value, file_value, excerpt, files, source, rule, quoted_from, form_changed, other } = flag.detail!;
  return (
    <>
      <p className="font-medium">{fieldName(field)}{other ? ` and ${fieldName(other.field)}: these do not agree` : flag.kind === "conflict" ? ": disagreement with a file" : rule.startsWith("scope_") ? ": does not seem to fit the scope" : flag.kind === "timeline_check" ? ": unusual" : ""}</p>
      <p>{flag.text}</p>
      {source === "claude" && (other ? <p>Claude noticed this. It can be mistaken, so read both.</p> : <p>Claude reported this while writing. It can be mistaken, so check it against the file.</p>)}
      {form_changed && <p>The form was edited after this was reported. Check whether it still applies.</p>}
      {other && (
        <dl className="mt-1 grid gap-x-3 sm:grid-cols-[10rem_1fr]">
          <dt className="font-medium">{fieldName(field)}</dt><dd className="whitespace-pre-wrap">“{form_value}”</dd>
          <dt className="font-medium">{fieldName(other.field)}</dt><dd className="whitespace-pre-wrap">“{other.value}”</dd>
        </dl>
      )}
      {flag.kind === "conflict" && (
        <dl className="mt-1 grid gap-x-3 sm:grid-cols-[6rem_1fr]">
          {form_value && <><dt className="font-medium">Form</dt><dd className="whitespace-pre-wrap">{form_value}</dd></>}
          {file_value && <><dt className="font-medium">File</dt><dd>{file_value}</dd></>}
          <dt className="font-medium">Filename</dt><dd>{files?.map(({ filename }) => filename).join(", ")}</dd>
          {excerpt && <><dt className="font-medium">In the file</dt><dd>“{excerpt}”{quoted_from && files && files.length > 1 && ` (${quoted_from})`}</dd></>}
        </dl>
      )}
    </>
  );
}

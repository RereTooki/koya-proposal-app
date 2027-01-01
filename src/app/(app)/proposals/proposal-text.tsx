import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import type { Flag } from "@/lib/generation/commitments";
import { comparable, type Source } from "@/lib/generation/sources";
import { partName, visibleSections, type SectionKey } from "@/lib/generation/visible";

type Props = {
  sections: Record<string, string>;
  flags?: Flag[];
  sources?: Source[];
  /** The owner's controls. Left out wherever the text is read-only. */
  sectionTools?: (section: SectionKey, text: ReactNode) => ReactNode;
  flagTools?: (flag: Flag) => ReactNode;
};

/** The saved proposal text, as plain text. React escapes it, so nothing in it can run. */
export function ProposalText({ sections, flags: all = [], sources = [], sectionTools = (_, text) => text, flagTools }: Props) {
  // Checks on the call details and files are shown in their own card (ChecksCard).
  const flags = all.filter((flag) => flag.section !== "details");
  const open = flags.filter((flag) => flag.status !== "dismissed");
  const dismissed = flags.filter((flag) => flag.status === "dismissed");
  return (
    <section aria-labelledby="proposal-text" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="proposal-text" className="text-lg font-semibold">Proposal text</h2>
      {open.length > 0 && (
        <div aria-label="Statements to check" role="group" className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="font-medium">Statements to check before this is submitted</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm wrap-anywhere">
            {open.map((flag) => (
              <li key={flag.id}>
                {flag.blocking && <strong>Blocks submission. </strong>}
                {partName(flag.section)}: “{flag.text}” — {flag.blocking ? "not found in the recorded details" : "a note only: the call details say the same"}
                {flag.sentence && <span className="block text-stone-700">In: “{flag.sentence}”</span>}
                {flag.support && <span className="block text-stone-700">{flag.support.field}: “{flag.support.quote}”</span>}
                {flag.blocking && flagTools?.(flag)}
              </li>
            ))}
          </ul>
          {flagTools && open.some((flag) => flag.blocking) && <p className="mt-1 text-sm">To settle one, correct the words in its section, or dismiss it with a written reason.</p>}
        </div>
      )}
      {dismissed.length > 0 && (
        <div aria-label="Dismissed statements" role="group" className="mt-3 rounded-md border border-stone-300 bg-stone-50 px-4 py-3">
          <p className="font-medium">Flagged statements that were dismissed</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm wrap-anywhere">
            {dismissed.map((flag) => (
              <li key={flag.id}>
                {partName(flag.section)}: “{flag.text}”{flag.sentence && ` in “${flag.sentence}”`}. Reason: <span className="whitespace-pre-wrap">{flag.reason}</span>
                <span className="block text-stone-600">{flag.dismissed_name ?? "Unknown user"}{flag.dismissed_at && `, ${formatDateTime(flag.dismissed_at)}`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-sm text-stone-600">The automatic check looks for patterns such as prices, dates and promises. It does not prove that anything is true, so a person must still read all of the text.</p>
      {visibleSections.map(({ key, title, parts }) => (
        <section key={key} id={key} aria-label={title} className="mt-5 border-t border-stone-100 pt-4 first-of-type:border-t-0">
          <h3 className="font-semibold text-teal-950">{title}</h3>
          {sectionTools(key, parts.map(([part, name]) => (
            <div key={part} className="mt-2">
              {name && <h4 className="text-sm font-medium text-stone-600">{name}</h4>}
              <Body text={sections[part] ?? ""} />
            </div>
          )))}
        </section>
      ))}
      <Sources sections={sections} sources={sources} />
    </section>
  );
}

/** What the text took from supporting files. For internal review only: it is never in a client document. */
function Sources({ sections, sources }: { sections: Record<string, string>; sources: Source[] }) {
  if (sources.length === 0) return null;
  const sent = sources.filter((source) => source.type === "sent");
  const quotes = sources.filter((source) => source.type === "quote");
  const conflicts = sources.filter((source) => source.type === "conflict");
  return (
    <div role="group" aria-label="Sources from supporting files" className="mt-5 border-t border-stone-200 pt-4">
      <h3 className="font-semibold text-teal-950">Sources from supporting files</h3>
      <p className="mt-1 text-sm text-stone-600">
        Internal only. A matching quotation shows that those words are in the file. It does not show that the statement reads them correctly, so check each one.
      </p>
      {sent.length > 0 && <p className="mt-2 text-sm wrap-anywhere">Files given to Claude: {[...new Set(sent.map((source) => source.filename))].join(", ")}</p>}
      {conflicts.length > 0 && (
        <ul aria-label="Disagreements between files" className="mt-2 space-y-1 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          {conflicts.map((conflict, index) => (
            <li key={index} className="wrap-anywhere">Disagreement{conflict.filenames.length > 0 && ` between ${conflict.filenames.join(" and ")}`}: {conflict.details}</li>
          ))}
        </ul>
      )}
      {quotes.length === 0 ? <p className="mt-2 text-sm">No statement was attributed to a file.</p> : (
        <ul className="mt-2 space-y-3 text-sm">
          {quotes.map((source, index) => (
            <li key={index} className="wrap-anywhere">
              <p><strong>{partName(source.part)}:</strong> {source.claim}</p>
              <p className="text-stone-700">{source.filename}: “{source.quote}”</p>
              <p className={source.verified ? "text-stone-600" : "font-medium text-red-800"}>
                {source.verified ? "Quotation found in the file" : "Unsupported: this quotation is not in the file. Do not rely on the statement."}
              </p>
              {!comparable(sections[source.part] ?? "").includes(comparable(source.claim)) && (
                <p className="text-stone-600">The section does not contain these exact words now.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Lines that start with "- " are shown as a list. Everything else keeps its line breaks. */
function Body({ text }: { text: string }) {
  if (!text.trim()) return <p className="text-stone-500 italic">Not written yet</p>;
  const lines = text.split("\n").filter((line) => line.trim());
  if (lines.every((line) => line.startsWith("- "))) {
    return <ul className="list-disc space-y-1 pl-5 wrap-anywhere">{lines.map((line, index) => <li key={index}>{line.slice(2)}</li>)}</ul>;
  }
  return <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>;
}

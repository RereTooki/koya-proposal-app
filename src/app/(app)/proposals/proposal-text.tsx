import type { Flag } from "@/lib/generation/commitments";

/** The six sections people see. Proposed Solution is stored as two parts. */
const sectionNames: [string, [string, string | null][]][] = [
  ["Introduction", [["introduction", null]]],
  ["Proposed Solution", [["project_scope", "Project scope"], ["recommended_approach", "Recommended approach"]]],
  ["Deliverables", [["deliverables", null]]],
  ["Timeline", [["timeline", null]]],
  ["Pricing", [["pricing", null]]],
  ["Next Steps", [["next_steps", null]]],
];
const partNames: Record<string, string> = Object.fromEntries(sectionNames.flatMap(([title, parts]) => parts.map(([key, name]) => [key, name ? `${title}: ${name}` : title])));

type Props = { sections: Record<string, string>; flags?: Flag[] };

/** The saved proposal text, as plain text. React escapes it, so nothing in it can run. */
export function ProposalText({ sections, flags = [] }: Props) {
  const open = flags.filter((flag) => flag.status === "open");
  return (
    <section aria-labelledby="proposal-text" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="proposal-text" className="text-lg font-semibold">Proposal text</h2>
      {open.length > 0 && (
        <div aria-label="Statements to check" role="group" className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="font-medium">Statements to check before this is submitted</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm wrap-anywhere">
            {open.map((flag) => (
              <li key={flag.id}>
                {partNames[flag.section] ?? flag.section}: “{flag.text}” — {flag.blocking ? "not found in the recorded details" : "mentioned in the call details, but not as an agreed price or timeline"}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-sm">This check looks for patterns. It does not prove that the rest is correct, so read all of the text.</p>
        </div>
      )}
      {sectionNames.map(([title, parts]) => (
        <section key={title} aria-label={title} className="mt-5 border-t border-stone-100 pt-4 first-of-type:border-t-0">
          <h3 className="font-semibold text-teal-950">{title}</h3>
          {parts.map(([key, name]) => (
            <div key={key} className="mt-2">
              {name && <h4 className="text-sm font-medium text-stone-600">{name}</h4>}
              <Body text={sections[key] ?? ""} />
            </div>
          ))}
        </section>
      ))}
    </section>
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

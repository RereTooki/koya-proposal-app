import { claudeParts, type ClaudePart } from "./parts";

/** The six sections people see, and the parts each is stored as. Safe to use in the browser. */
export const visibleSections = [
  { key: "introduction", title: "Introduction", parts: [["introduction", null]] },
  { key: "proposed_solution", title: "Proposed Solution", parts: [["project_scope", "Project scope"], ["recommended_approach", "Recommended approach"]] },
  { key: "deliverables", title: "Deliverables", parts: [["deliverables", null]] },
  { key: "timeline", title: "Timeline", parts: [["timeline", null]] },
  { key: "pricing", title: "Pricing", parts: [["pricing", null]] },
  { key: "next_steps", title: "Next Steps", parts: [["next_steps", null]] },
] as const;

export type SectionKey = (typeof visibleSections)[number]["key"];
/** Written by Claude and editable by a person. */
export const writtenSections = ["introduction", "proposed_solution", "deliverables", "next_steps"] as const;
export type WrittenSection = (typeof writtenSections)[number];
/** Written only by this app, from the call details. */
export const appSections = ["timeline", "pricing"] as const;
export type AppSection = (typeof appSections)[number];

export const isWritten = (key: string): key is WrittenSection => (writtenSections as readonly string[]).includes(key);

export function partsOf(section: WrittenSection): ClaudePart[] {
  const keys = visibleSections.find(({ key }) => key === section)!.parts.map(([key]) => key as string);
  return claudeParts.filter((part) => keys.includes(part));
}

export const sectionTitle = (key: string): string => visibleSections.find((section) => section.key === key)?.title ?? key;

/** The full name of a stored part, for example "Proposed Solution: Project scope". */
export function partName(part: string): string {
  if (part === "details") return "Call details and files";
  for (const { title, parts } of visibleSections) for (const [key, name] of parts) if (key === part) return name ? `${title}: ${name}` : title;
  return part;
}

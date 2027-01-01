// What a version records about supporting files. Safe to use in the browser.
import type { ClaudePart } from "./parts";

export type Document = { id: string; filename: string; text: string };

export type Source =
  /** A file Claude was given when text was written. */
  | { type: "sent"; material_id: string; filename: string }
  /**
   * A statement Claude says it took from a file. `verified` means only that the quotation is in the
   * file's text. It does not show that the statement reads it correctly.
   */
  | { type: "quote"; part: ClaudePart; material_id: string | null; filename: string; claim: string; quote: string; verified: boolean }
  /** Files that disagree, as noticed by Claude. */
  | { type: "conflict"; details: string; filenames: string[] };

/** Claude's account of the files, before it has been checked. */
export type Evidence = {
  sources: { part: ClaudePart; document: string; claim: string; quote: string }[];
  conflicts: {
    details: string; documents: string[];
    /** The call detail it concerns, the words in it, and the words in a file. Checked before they are shown. */
    field: ConflictTopic; call_detail: string; quote: string;
  }[];
};

export const conflictTopics = ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services", "other"] as const;
export type ConflictTopic = (typeof conflictTopics)[number];

const MIN_QUOTE = 12;

/** Spacing, quotation marks, dashes and capitals differ between a file and a copy of it. Words do not. */
export function comparable(text: string): string {
  return text.normalize("NFKC").replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐-―−]/g, "-")
    .replace(/\u00AD/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export const quoteExists = (quote: string, text: string) => comparable(quote).length >= MIN_QUOTE && comparable(text).includes(comparable(quote));

/** The documents are named doc1, doc2 and so on to Claude, so a filename cannot steer anything. */
export const documentName = (index: number) => `doc${index + 1}`;

export function checkEvidence(evidence: Evidence, documents: Document[]): Source[] {
  const byName = new Map(documents.map((document, index) => [documentName(index), document]));
  const sent: Source[] = documents.map(({ id, filename }) => ({ type: "sent", material_id: id, filename }));
  const quotes: Source[] = evidence.sources.map(({ part, document, claim, quote }) => {
    const found = byName.get(document);
    return {
      type: "quote", part, claim, quote,
      material_id: found?.id ?? null, filename: found?.filename ?? "A file that was not provided",
      verified: found !== undefined && quoteExists(quote, found.text),
    };
  });
  const conflicts: Source[] = evidence.conflicts.map(({ details, documents: names }) => ({
    type: "conflict", details, filenames: [...new Set(names.flatMap((name) => byName.get(name)?.filename ?? []))],
  }));
  return [...sent, ...quotes, ...conflicts];
}

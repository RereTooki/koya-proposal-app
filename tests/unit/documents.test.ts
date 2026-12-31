import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { renderProposal, type ProposalDocument } from "@/lib/documents/pdf";

const proposal: ProposalDocument = {
  clientName: "Amara Cole", companyName: "Harbour Goods Ltd", salespersonName: "Tunde Bello", dateOfCall: "2026-12-20",
  sections: {
    introduction: "Thank you for speaking with us.", project_scope: "An order tracking portal.",
    recommended_approach: "Review, then build.", deliverables: Array.from({ length: 90 }, (_, i) => `- Deliverable number ${i + 1}`).join("\n"),
    timeline: "Proposed timeline: 8 weeks", pricing: "Proposed price: ₦5,000,000.00 (NGN)", next_steps: "Reply to agree. <b>not markup</b>",
  },
};
const pagesOf = async (bytes: Buffer) => (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: false })).text;

// Making a PDF takes seconds on a busy computer.
describe("proposal PDF", { timeout: 30_000 }, () => {
  it("T50: every page of a draft is marked DRAFT", async () => {
    const pages = await pagesOf(await renderProposal(proposal, { draft: true }));
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((page, index) => {
      expect(page).toContain("DRAFT");
      // The footer was once silently left out by a style the library mishandles.
      expect(page.replace(/\s+/g, " ")).toContain(`Page ${index + 1} of ${pages.length}`);
    });
  });

  it("T51: the final PDF has no watermark and carries the version's words, names and naira", async () => {
    const all = (await pagesOf(await renderProposal(proposal, { draft: false }))).join("\n").replace(/\s+/g, " ");
    expect(all).not.toContain("DRAFT");
    for (const words of ["Proposal for Amara Cole", "Harbour Goods Ltd", "Prepared by Tunde Bello", "20 December 2026", "1. Introduction", "Project Scope",
      "Recommended Approach", "Deliverable number 90", "Proposed timeline: 8 weeks", "₦5,000,000.00", "<b>not markup</b>", "Warm regards,"]) expect(all).toContain(words);
  });
});

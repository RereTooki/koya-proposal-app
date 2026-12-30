import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { toFormValues } from "@/lib/intake/form-values";
import { IntakeForm } from "../../intake-form";
import { getOwnProposal, readProposalId } from "../data";

export const metadata: Metadata = { title: "Edit proposal" };

const reviewWarnings: Record<string, string> = {
  pending_approval: "This proposal is waiting for approval. Saving a change withdraws it, and the new version must be submitted again.",
  approved: "This proposal is approved. Saving a change creates a new version that needs fresh approval.",
};

export default async function EditProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = readProposalId((await params).id);
  const proposal = await getOwnProposal(id);
  if (!proposal) notFound();
  const warning = reviewWarnings[proposal.status];
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold wrap-anywhere">Edit {proposal.intake.company_name}</h1>
      {warning && <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">{warning}</p>}
      <IntakeForm userId={user.id} salespersonName={user.full_name} proposal={{ id, version: proposal.current_version, values: toFormValues(proposal.intake) }} />
    </div>
  );
}

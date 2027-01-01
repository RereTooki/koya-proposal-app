import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { formatDateTime, statusNames } from "@/lib/format";
import { ChecksCard } from "../../../checks-card";
import { IntakeDetails } from "../../../intake-details";
import { ProposalText } from "../../../proposal-text";
import { TermsCard } from "../../../terms-card";
import { getVersions, readProposalId } from "../../data";
import { RestoreButton } from "./restore-button";

export const metadata: Metadata = { title: "Version" };

export default async function VersionPage({ params }: { params: Promise<{ id: string; n: string }> }) {
  const user = await requireUser();
  const { id: rawId, n } = await params;
  const id = readProposalId(rawId);
  if (!/^[1-9]\d{0,8}$/.test(n)) notFound();
  const found = await getVersions(id, user.role === "approver");
  const version = found?.versions.find((item) => item.number === Number(n));
  if (!found || !version) notFound();
  const { current, status } = found;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href={`/proposals/${id}/versions`} className="text-sm text-teal-900 underline">All versions</Link>
        <h1 className="mt-3 text-2xl font-semibold wrap-anywhere">Version {version.number}: {version.intake.company_name}</h1>
        <p className="mt-1 text-stone-600">
          Saved by {version.author}, {formatDateTime(version.savedAt)}. {version.description.charAt(0).toUpperCase() + version.description.slice(1)}.
        </p>
        {version.approval && <p className="mt-1 text-sm">Approval of this version: {statusNames[version.approval]}</p>}
      </div>
      {current !== null && (
        <p className="rounded-md border border-stone-300 bg-white px-4 py-3">
          {version.number === current
            ? "This is the current version."
            : `This is an older version, kept for reference. The current version is ${current}.`}{" "}
          Saved versions cannot be edited.
        </p>
      )}
      {current !== null && version.number < current && (
        <RestoreButton userId={user.id} proposalId={id} sourceVersion={version.number} currentVersion={current}
          underReview={status === "pending_approval" || status === "approved"} />
      )}
      <ChecksCard flags={version.flags} />
      {version.hasText && <TermsCard terms={version.terms} />}
      {version.hasText && <ProposalText sections={version.sections} flags={version.flags} sources={version.sources} />}
      <IntakeDetails intake={version.intake} />
    </div>
  );
}

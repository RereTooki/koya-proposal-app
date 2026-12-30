import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { formatDateTime, statusNames } from "@/lib/format";
import { getVersions, readProposalId } from "../data";

export const metadata: Metadata = { title: "Version history" };

export default async function VersionsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = readProposalId((await params).id);
  const found = await getVersions(id, user.role === "approver");
  if (!found) notFound();
  const owner = found.current !== null;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href={`/proposals/${id}`} className="text-sm text-teal-900 underline">Back to the proposal</Link>
        <h1 className="mt-3 text-2xl font-semibold wrap-anywhere">{owner ? "Version history" : "Submitted versions"}: {found.company}</h1>
        <p className="mt-1 text-stone-600">
          {owner ? "Every save is kept. Open a version to read it or restore it." : "You can see the versions that were submitted for approval."}
        </p>
      </div>
      <ol aria-label="Versions" className="space-y-3">
        {found.versions.map((version) => (
          <li key={version.number} className="rounded-md border border-stone-200 bg-white p-4">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link href={`/proposals/${id}/versions/${version.number}`} className="font-semibold text-teal-900 underline">Version {version.number}</Link>
              {version.number === found.current && <span className="rounded-full bg-teal-800 px-2.5 py-0.5 text-xs font-medium text-white">Current</span>}
              {version.approval && <span className="rounded-full border border-stone-300 px-2.5 py-0.5 text-xs">{statusNames[version.approval]}</span>}
            </p>
            <p className="mt-1 first-letter:uppercase">{version.description}</p>
            {version.changed.length > 0 && <p className="text-sm text-stone-700">Changed: {version.changed.join(", ")}</p>}
            <p className="mt-1 text-sm text-stone-600">{version.author}, {formatDateTime(version.savedAt)}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

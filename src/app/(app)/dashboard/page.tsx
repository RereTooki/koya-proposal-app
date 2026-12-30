import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ownStatuses, readQuery, submissionStatuses } from "@/lib/dashboard";
import { readStoredIntake } from "@/lib/intake/stored";
import { labels, missingItems } from "@/lib/intake/validate";
import { createUserClient } from "@/lib/supabase/server";
import { Filters } from "./filters";
import { Results } from "./results";

export const metadata: Metadata = { title: "Dashboard" };

type Props = { searchParams: Promise<{ created?: string | string[]; q?: string | string[]; status?: string | string[]; page?: string | string[] }> };

export default async function DashboardPage({ searchParams }: Props) {
  const user = await requireUser();
  const isApprover = user.role === "approver";
  const params = await searchParams;
  const statuses = isApprover ? submissionStatuses : ownStatuses;
  const query = readQuery(params, statuses);
  const created = z.uuid().safeParse(params.created);

  return (
    <>
      {!isApprover && created.success && <DraftSaved proposalId={created.data} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{isApprover ? "Submitted proposals" : "Your proposals"}</h1>
        {!isApprover && <Link href="/proposals/new" className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">New proposal</Link>}
      </div>
      <Filters isApprover={isApprover} query={query} statuses={statuses} />
      {/* The key shows the loading message again for each new search, filter or page. */}
      <Suspense key={JSON.stringify(query)} fallback={<p className="mt-6 text-stone-600">Loading…</p>}>
        <Results isApprover={isApprover} query={query} />
      </Suspense>
    </>
  );
}

/** Confirms a new draft by reading it back, so the message cannot appear for something that was not saved. */
async function DraftSaved({ proposalId }: { proposalId: string }) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("proposal_versions").select("intake").eq("proposal_id", proposalId)
    .order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const intake = readStoredIntake(data.intake);
  const missing = missingItems(intake, "submit").map((item) => (item === "price" ? labels.price_type : labels[item]));
  return (
    <div role="status" className="mb-6 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 text-teal-950">
      <p className="font-medium">Draft saved for {intake.company_name}. It has not been submitted for approval.</p>
      {missing.length > 0 && <p className="mt-1 text-sm">Still needed before submission: {missing.join(", ")}.</p>}
    </div>
  );
}

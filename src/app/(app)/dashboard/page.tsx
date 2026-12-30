import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { labels, missingItems, type Intake } from "@/lib/intake/validate";
import { createUserClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

const statusNames: Record<string, string> = {
  draft: "Draft",
  needs_clarification: "Needs clarification",
  ready_for_review: "Ready for review",
  pending_approval: "Pending approval",
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
  // A submission that the owner replaced with a newer edit. It can no longer be decided.
  superseded: "Superseded",
};

type Row = { id: string; company: string; client: string; status: string; version: number; date: string };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ created?: string | string[] }> }) {
  const user = await requireUser();
  const isApprover = user.role === "approver";
  const rows = isApprover ? await submissions() : await ownProposals();
  const created = z.uuid().safeParse((await searchParams).created);

  return (
    <>
      {!isApprover && created.success && <DraftSaved proposalId={created.data} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{isApprover ? "Submitted proposals" : "Your proposals"}</h1>
        {!isApprover && <Link href="/proposals/new" className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">New proposal</Link>}
      </div>
      {rows.length === 0 ? (
        <p className="mt-6 text-stone-600">
          {isApprover ? "No proposals have been submitted for approval." : "You have no proposals yet."}
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-md border border-stone-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-100">
              <tr>{["Company", "Client", "Status", "Version", isApprover ? "Submitted" : "Updated"].map((name) => <th key={name} scope="col" className="px-4 py-3 font-medium">{name}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0">
                  <td className="px-4 py-3 font-medium">{row.company}</td>
                  <td className="px-4 py-3">{row.client}</td>
                  <td className="px-4 py-3">{statusNames[row.status] ?? row.status}</td>
                  <td className="px-4 py-3">{row.version}</td>
                  <td className="px-4 py-3">{new Date(row.date).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Confirms a new draft by reading it back, so the message cannot appear for something that was not saved. */
async function DraftSaved({ proposalId }: { proposalId: string }) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("proposal_versions").select("intake").eq("proposal_id", proposalId)
    .order("version_number", { ascending: false }).limit(1).maybeSingle();
  const intake = data?.intake as Intake | undefined;
  if (!intake?.estimated_pricing) return null;
  const missing = missingItems(intake, "submit").map((item) => (item === "price" ? "Price" : labels[item]));
  return (
    <div role="status" className="mb-6 rounded-md border border-teal-300 bg-teal-50 px-4 py-3 text-teal-950">
      <p className="font-medium">Draft saved for {intake.company_name}. It has not been submitted for approval.</p>
      {missing.length > 0 && <p className="mt-1 text-sm">Still needed before submission: {missing.join(", ")}.</p>}
    </div>
  );
}

/** The latest state of the salesperson's own proposals. Row-level security hides everyone else's. */
async function ownProposals(): Promise<Row[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("proposals")
    .select("id, company:company_name, client:client_name, status, version:current_version, date:updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Could not load proposals");
  return data;
}

/** What was submitted, exactly as submitted. Later edits stay private to the owner until they are submitted. */
async function submissions(): Promise<Row[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("approval_queue")
    .select("id:request_id, company:company_name, client:client_name, status, version:version_number, date:submitted_at")
    .order("submitted_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Could not load submissions");
  return data;
}

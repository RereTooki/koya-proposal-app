import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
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

export default async function DashboardPage() {
  const user = await requireUser();
  const isApprover = user.role === "approver";
  const rows = isApprover ? await submissions() : await ownProposals();

  return (
    <>
      <h1 className="text-2xl font-semibold">{isApprover ? "Submitted proposals" : "Your proposals"}</h1>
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

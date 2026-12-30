import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createUserClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

const statusNames: Record<string, string> = {
  draft: "Draft",
  needs_clarification: "Needs clarification",
  ready_for_review: "Ready for review",
  pending_approval: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
};

export default async function DashboardPage() {
  const user = await requireUser();
  const supabase = await createUserClient();
  // Row-level security decides which proposals come back.
  const { data, error } = await supabase
    .from("proposals")
    .select("id, company_name, client_name, status, current_version, updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Could not load proposals");

  return (
    <>
      <h1 className="text-2xl font-semibold">{user.role === "approver" ? "Submitted proposals" : "Your proposals"}</h1>
      {data.length === 0 ? (
        <p className="mt-6 text-stone-600">
          {user.role === "approver" ? "No proposals have been submitted for approval." : "You have no proposals yet."}
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-md border border-stone-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-100">
              <tr>{["Company", "Client", "Status", "Version", "Updated"].map((name) => <th key={name} scope="col" className="px-4 py-3 font-medium">{name}</th>)}</tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0">
                  <td className="px-4 py-3 font-medium">{row.company_name}</td>
                  <td className="px-4 py-3">{row.client_name}</td>
                  <td className="px-4 py-3">{statusNames[row.status] ?? row.status}</td>
                  <td className="px-4 py-3">{row.current_version}</td>
                  <td className="px-4 py-3">{new Date(row.updated_at).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

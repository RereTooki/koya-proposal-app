import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { IntakeForm } from "../intake-form";

export const metadata: Metadata = { title: "New proposal" };

export default async function NewProposalPage() {
  const user = await requireUser();
  if (user.role !== "salesperson") redirect("/dashboard");
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold">New proposal</h1>
      <p className="mt-2 text-stone-600">
        Record what you know from the call. You can save a draft with only the client and company names, and leave anything you do not know blank.
      </p>
      <IntakeForm userId={user.id} salespersonName={user.full_name} />
    </div>
  );
}

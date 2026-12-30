import Link from "next/link";

export default function ProposalNotFound() {
  return (
    <div className="mx-auto max-w-lg py-12">
      <h1 className="text-xl font-semibold">Proposal not found</h1>
      <p className="mt-2 text-stone-600">It does not exist, or your account does not have access to it.</p>
      <Link href="/dashboard" className="mt-6 inline-block text-teal-900 underline">Back to dashboard</Link>
    </div>
  );
}

"use client";

/** Shown when the list cannot be loaded. It never shows the technical cause. */
export default function DashboardError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-md border border-red-300 bg-red-50 px-4 py-6 text-center text-red-900">
      <h1 className="text-lg font-semibold">The dashboard could not be loaded</h1>
      <p className="mt-1">Nothing was changed or lost. Check your connection, then try again.</p>
      <button type="button" onClick={() => retry()} className="mt-4 rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">Try again</button>
    </div>
  );
}

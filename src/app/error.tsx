"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg px-6 py-24">
      <h1 className="text-xl font-semibold">This page could not be loaded</h1>
      <p className="mt-2 text-stone-600">
        The service may be temporarily unavailable. Loading this page did not change any saved proposals.
      </p>
      <button onClick={reset} className="mt-6 rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">
        Try again
      </button>
    </main>
  );
}

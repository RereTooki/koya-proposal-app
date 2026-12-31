import type { ReviewFailure } from "./use-review";

export function FailureBox({ failure }: { failure: ReviewFailure | null }) {
  if (!failure) return null;
  return (
    <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
      <p>{failure.message}</p>
      {failure.needsSignIn && <p className="mt-1"><a href="/login" target="_blank" rel="noopener" className="underline">Sign in using a new tab</a></p>}
    </div>
  );
}

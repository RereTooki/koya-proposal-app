"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

const inputClass =
  "mt-1 block w-full rounded-md border border-stone-400 bg-white px-3 py-2 focus:outline-2 focus:outline-offset-1 focus:outline-teal-700";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action} className="mt-8 space-y-5">
      <input type="hidden" name="next" value={next} />
      {state.error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          {state.error}
        </p>
      )}
      <label className="block text-sm font-medium">
        Email address
        <input name="email" type="email" autoComplete="username" required defaultValue={state.email} className={inputClass} />
      </label>
      <label className="block text-sm font-medium">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={inputClass} />
      </label>
      <button disabled={pending} className="w-full rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900 disabled:opacity-60">
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

"use client";

import { useEffect, type FormEvent } from "react";
import { logout } from "@/app/login/actions";
import { announceSignOut, clearDrafts, hasDrafts, onSignOut, removeStaleDrafts } from "@/lib/intake/draft-storage";

/** The sign-out button. It also makes sure unsaved text never outlives the account that typed it. */
export function SignOutButton({ userId }: { userId: string }) {
  useEffect(() => {
    removeStaleDrafts(userId);
    return onSignOut(clearDrafts);
  }, [userId]);

  function submit(event: FormEvent<HTMLFormElement>) {
    if (hasDrafts() && !window.confirm("You have unsaved changes. Signing out removes them. Sign out anyway?")) {
      event.preventDefault();
      return;
    }
    announceSignOut();
  }
  return (
    <form action={logout} onSubmit={submit}>
      <button className="rounded-md border border-stone-300 px-3 py-1.5 hover:bg-stone-100">Sign out</button>
    </form>
  );
}

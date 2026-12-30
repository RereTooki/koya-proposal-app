import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safeRedirectPath((await searchParams).next);
  if (await getCurrentUser()) redirect(next);
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6 py-12">
      <p className="text-sm font-semibold text-teal-800">Koya Talent</p>
      <h1 className="mt-1 text-2xl font-semibold">Sign in to Proposals</h1>
      <LoginForm next={next} />
      <p className="mt-6 text-sm text-stone-600">Accounts are created by an administrator. Contact them if you need access.</p>
    </main>
  );
}

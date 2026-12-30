import Link from "next/link";
import { logout } from "@/app/login/actions";
import { requireUser } from "@/lib/auth";

const roleNames = { salesperson: "Salesperson", approver: "Approver" };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <Link href="/dashboard" className="font-semibold text-teal-900">Koya Talent Proposals</Link>
          <div className="flex items-center gap-4 text-sm">
            <span>{user.full_name} <span className="text-stone-600">({roleNames[user.role]})</span></span>
            <form action={logout}>
              <button className="rounded-md border border-stone-300 px-3 py-1.5 hover:bg-stone-100">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { getSettings } from "@/lib/settings";
import { Brand } from "@/components/brand";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const [s, session] = await Promise.all([getSettings(), auth()]);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-white/5 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
          <Brand name={s.brandName} logoUrl={s.logoUrl} />
          <nav className="hidden items-center gap-6 text-sm text-zinc-300 md:flex">
            <Link href="/#plans" className="hover:text-white">Plans</Link>
            <Link href="/#configurator" className="hover:text-white">Custom server</Link>
            <Link href="/order" className="hover:text-white">Order</Link>
            {s.discordInviteUrl && (
              <a href={s.discordInviteUrl} target="_blank" rel="noreferrer" className="hover:text-white">Discord</a>
            )}
          </nav>
          <div className="flex items-center gap-2">
            {session?.user ? (
              <>
                {session.user.role !== "USER" && (
                  <Link href="/admin" className="btn-ghost btn-sm">Admin</Link>
                )}
                <Link href="/dashboard" className="btn-primary btn-sm">Dashboard</Link>
              </>
            ) : (
              <>
                <Link href="/login" className="btn-ghost btn-sm">Sign in</Link>
                <Link href="/register" className="btn-primary btn-sm">Get started</Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-white/5 py-8 text-center text-sm text-zinc-500">
        © {new Date().getFullYear()} {s.brandName} · Hosted in Qatar 🇶🇦 · Prices in {s.currency} · Wallet-only billing
      </footer>
    </div>
  );
}

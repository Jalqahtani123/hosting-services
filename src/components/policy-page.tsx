import type { ReactNode } from "react";
import Link from "next/link";

export const POLICY_UPDATED = "15 December 2026";

export const POLICY_LINKS = [
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/refunds", label: "Refund Policy" },
] as const;

export function PolicyPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6" data-testid="policy-page">
      <h1 className="display text-2xl sm:text-3xl">{title}</h1>
      <p className="mt-1 text-sm text-zinc-400">Last updated {POLICY_UPDATED}</p>
      <div className="mt-8 space-y-8 text-[15px] leading-relaxed text-zinc-300">{children}</div>
      <nav className="mt-12 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-6 text-sm" aria-label="Policies">
        {POLICY_LINKS.map((l) => <Link key={l.href} href={l.href} className="text-zinc-300 underline underline-offset-2 hover:text-white">{l.label}</Link>)}
      </nav>
    </article>
  );
}

export function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold text-white">{title}</h2>
      <div className="space-y-3 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:ps-5">{children}</div>
    </section>
  );
}

/** One line under checkout buttons and top-up forms. */
export function PolicyNotice({ className }: { className?: string }) {
  return (
    <p className={className ?? "text-xs text-zinc-400"} data-testid="policy-notice">
      By paying you agree to our <Link href="/terms" target="_blank" className="text-zinc-300 underline underline-offset-2 hover:text-white">Terms</Link>,{" "}
      <Link href="/privacy" target="_blank" className="text-zinc-300 underline underline-offset-2 hover:text-white">Privacy Policy</Link> and{" "}
      <Link href="/refunds" target="_blank" className="text-zinc-300 underline underline-offset-2 hover:text-white">Refund Policy</Link>.
    </p>
  );
}

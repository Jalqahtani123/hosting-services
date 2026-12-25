import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main dir="ltr" lang="en" data-lang="en" className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <h1 className="text-7xl font-semibold tabular-nums text-accent-fg">404</h1>
      <p className="text-text-secondary">This page wandered off into the Nether.</p>
      <Link href="/" className="btn-sand coarse:min-h-11">Back to spawn</Link>
    </main>
  );
}

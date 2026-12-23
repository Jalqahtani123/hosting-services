import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <h1 className="text-7xl font-semibold text-indigo-200">404</h1>
      <p className="text-zinc-400">This page wandered off into the Nether.</p>
      <Link href="/" className="btn-violet coarse:min-h-11">Back to spawn</Link>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

/** Rendered inside the app shell's main landmark, so it must not add a second one. */
export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-7xl font-semibold tabular-nums text-accent-primary">404</h1>
      <p className="text-text-secondary">This page wandered off into the Nether.</p>
      <Link href="/" className="btn-sand">Back to spawn</Link>
    </div>
  );
}

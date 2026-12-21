import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="text-7xl font-semibold text-brand">404</div>
      <p className="text-zinc-400">This page wandered off into the Nether.</p>
      <Link href="/" className="btn-primary">Back to spawn</Link>
    </div>
  );
}

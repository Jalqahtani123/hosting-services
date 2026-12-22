import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <div className="text-7xl font-semibold text-indigo-200">404</div>
      <p className="text-zinc-400">This page wandered off into the Nether.</p>
      <Link href="/" className="btn-violet coarse:min-h-11">Back to spawn</Link>
    </div>
  );
}

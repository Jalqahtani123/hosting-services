"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <div className="text-2xl font-semibold text-white">Something went wrong</div>
      <p className="max-w-md text-sm text-zinc-400">{error.digest ? `Error reference: ${error.digest}` : error.message}</p>
      <button className="btn-violet" onClick={reset}>Try again</button>
    </div>
  );
}

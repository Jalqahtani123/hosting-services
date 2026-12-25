"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div dir="ltr" lang="en" data-lang="en" className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <div className="text-2xl font-semibold text-text-primary">Something went wrong</div>
      <p className="max-w-md text-sm text-text-secondary">{error.digest ? `Error reference: ${error.digest}` : error.message}</p>
      <button className="btn-sand" onClick={reset}>Try again</button>
    </div>
  );
}

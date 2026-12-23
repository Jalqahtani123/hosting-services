/** First focusable element of a page: jumps keyboard users past the header to `<main id="main">`. Hidden until focused. */
export function SkipLink({ label = "Skip to content" }: { label?: string }) {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:border focus:border-white/25 focus:bg-zinc-900/95 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg focus:backdrop-blur"
    >
      {label}
    </a>
  );
}

import { Archive, FolderOpen, Globe, Puzzle, SlidersHorizontal, SquareTerminal, Users } from "lucide-react";
import { PLATFORM_FEATURES, type PlatformFeature } from "@/lib/platform-features";

const ICONS: Record<PlatformFeature["icon"], typeof Puzzle> = {
  terminal: SquareTerminal,
  folder: FolderOpen,
  globe: Globe,
  sliders: SlidersHorizontal,
  backup: Archive,
  users: Users,
  puzzle: Puzzle,
};

/** What every server includes: seven real capabilities, two columns on desktop and one on phones. */
export function PlatformFeatures({ title = "Everything you need to manage your server", subtitle = "Every tool is built into the panel, so running a Minecraft server stays simple." }: { title?: string; subtitle?: string }) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6" data-testid="platform-features">
      <div className="mx-auto mb-8 max-w-2xl text-center">
        <h2 className="text-2xl font-black text-white sm:text-3xl">{title}</h2>
        <p className="mt-2 text-sm text-zinc-400 sm:text-base">{subtitle}</p>
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {PLATFORM_FEATURES.map((f) => {
          const Icon = ICONS[f.icon];
          return (
            <li key={f.id} className="card flex min-w-0 items-start gap-4 p-5 transition hover:border-brand/40" data-testid={`feature-${f.id}`}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"><Icon className="h-5 w-5" /></span>
              <span className="min-w-0">
                <h3 className="font-bold text-white">{f.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-zinc-400">{f.description}</p>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

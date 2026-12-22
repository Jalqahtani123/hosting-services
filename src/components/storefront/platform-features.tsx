"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Archive, ArrowRight, FolderOpen, Globe, Paintbrush, Puzzle, SquareTerminal, Stethoscope, ToggleRight, Users, Wrench } from "lucide-react";
import { PLATFORM_FEATURES, type PlatformFeature } from "@/lib/platform-features";
import { cn } from "@/lib/utils";
import { translate, type Lang } from "@/lib/i18n-dict";
import { NetherConverter } from "@/components/demo/nether-converter";

const CHIP_ICONS: Partial<Record<PlatformFeature["icon"], typeof Puzzle>> = {
  folder: FolderOpen,
  globe: Globe,
  backup: Archive,
  users: Users,
};
/** features shown in the demo block / tools tile above; the rest sit in the quiet strip below */
const TILE_IDS = ["addons", "console", "properties"];

function Tile({ id, icon: Icon, title, text, className, children }: { id: string; icon: typeof Puzzle; title: string; text: string; className?: string; children: ReactNode }) {
  return (
    <article className={cn("flex min-w-0 flex-col border-t border-white/[0.08] pt-5", className)} data-testid={`feature-${id}`}>
      <header className="mb-4">
        <h3 className="flex items-center gap-2 font-medium leading-tight tracking-tight text-white"><Icon className="h-4 w-4 shrink-0 text-white/50" />{title}</h3>
        <p className="mt-1 text-sm leading-snug text-white/58">{text}</p>
      </header>
      <div className="min-w-0">{children}</div>
    </article>
  );
}

/** The three things a visitor can try; icon + i18n key. */
const DEMO_LINES = [
  { icon: ToggleRight, key: "demo.cta.l1" },
  { icon: Stethoscope, key: "demo.cta.l2" },
  { icon: Paintbrush, key: "demo.cta.l3" },
] as const;

/** Leads to the interactive /demo panel. In the admin appearance preview nothing may navigate, so it renders a span. */
function DemoCta({ lang, preview }: { lang: Lang; preview?: boolean }) {
  const tr = (k: string) => translate(lang, k);
  const button = "btn-violet min-h-12 px-6 text-base";
  const label = (
    <>
      {tr("demo.cta.button")} <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
    </>
  );
  return (
    <article className="glass-violet flex min-w-0 flex-col gap-5 p-6 sm:p-8 lg:col-span-4" data-testid="demo-cta">
      <header>
        <div className="eyebrow mb-2">{tr("demo.cta.eyebrow")}</div>
        <h3 className="display text-xl sm:text-2xl">{tr("demo.cta.title")}</h3>
        <p className="mt-2 max-w-xl text-sm leading-snug text-white/58 sm:text-base">{tr("demo.cta.text")}</p>
      </header>
      <ul className="grid gap-2.5 sm:grid-cols-3" data-testid="demo-cta-lines">
        {DEMO_LINES.map(({ icon: Icon, key }) => (
          <li key={key} className="flex min-w-0 items-start gap-3 rounded-lg bg-white/10 p-3 text-sm leading-snug text-zinc-100 sf:border sf:border-indigo-300/15 sf:bg-indigo-400/[0.10]">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-white/70 sf:text-indigo-200" aria-hidden />
            <span className="min-w-0">{tr(key)}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {preview ? (
          <span className={cn(button, "cursor-default")}>{label}</span>
        ) : (
          <Link href="/demo?tab=addons" className={button} data-testid="demo-cta-link">
            {label}
          </Link>
        )}
        <span className="text-xs text-white/58">{tr("demo.cta.note")}</span>
      </div>
    </article>
  );
}

/** One "See Demo" call to action, the Overworld/Nether converter and a quiet strip for the other panel features. The plugin, crash-doctor and MOTD previews live on /demo. */
export function PlatformFeatures({ title = "Everything you need to manage your server", subtitle = "Every tool is built into the panel, so running a Minecraft server stays simple.", lang = "en", preview }: { title?: string; subtitle?: string; lang?: Lang; preview?: boolean }) {
  const tr = (k: string) => translate(lang, k);
  const strip = PLATFORM_FEATURES.filter((f) => !TILE_IDS.includes(f.id));
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" data-testid="platform-features">
      <div className="mb-8 max-w-2xl">
        <div className="eyebrow mb-2">{tr("feat.eyebrow")}</div>
        <h2 className="display text-2xl sm:text-4xl">{title}</h2>
        <p className="mt-2 text-sm text-zinc-400 sm:text-base">{subtitle}</p>
      </div>
      <div className="grid gap-x-10 gap-y-10 lg:grid-cols-6">
        <DemoCta lang={lang} preview={preview} />
        <Tile id="tools" icon={Wrench} title={tr("feat.tools.t")} text={tr("feat.tools.d")} className="lg:col-span-2">
          <NetherConverter lang={lang} resultTestId="nether-result" />
        </Tile>
      </div>
      <ul className="mt-10 grid border-t border-white/[0.08] sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-4">
        {strip.map((f) => {
          const Icon = CHIP_ICONS[f.icon] ?? SquareTerminal;
          return (
            <li key={f.id} className="flex min-w-0 items-start gap-3 border-b border-white/[0.06] py-4" data-testid={`feature-${f.id}`}>
              <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-zinc-400" />
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-white">{tr(`pf.${f.id}.t`)}</h3>
                <p className="mt-0.5 text-xs leading-snug text-zinc-400">{tr(`pf.${f.id}.d`)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

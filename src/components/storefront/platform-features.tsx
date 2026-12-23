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
    <article className={cn("flex min-w-0 flex-col rounded-xl border border-border-subtle bg-bg-surface p-5", className)} data-testid={`feature-${id}`}>
      <header className="mb-4">
        <h3 className="flex items-center gap-2 font-medium leading-tight tracking-tight text-text-primary"><Icon className="h-4 w-4 shrink-0 text-accent-primary" />{title}</h3>
        <p className="mt-1 text-sm leading-snug text-text-secondary">{text}</p>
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
  const button = "btn-sand min-h-12 px-6 text-base";
  const label = (
    <>
      {tr("demo.cta.button")} <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
    </>
  );
  return (
    <article className="glass-sand flex min-w-0 flex-col gap-5 p-6 lg:col-span-4" data-testid="demo-cta">
      <header>
        <div className="eyebrow mb-2">{tr("demo.cta.eyebrow")}</div>
        <h3 className="display text-xl sm:text-2xl">{tr("demo.cta.title")}</h3>
        <p className="mt-2 max-w-xl text-sm leading-snug text-text-secondary sm:text-base">{tr("demo.cta.text")}</p>
      </header>
      <ul className="grid gap-2.5 sm:grid-cols-3" data-testid="demo-cta-lines">
        {DEMO_LINES.map(({ icon: Icon, key }) => (
          <li key={key} className="flex min-w-0 items-start gap-3 rounded-lg border border-border-subtle bg-bg-inset p-3 text-sm leading-snug text-text-primary">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent-primary" aria-hidden />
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
        <span className="text-xs text-text-secondary">{tr("demo.cta.note")}</span>
      </div>
    </article>
  );
}

/** One "See Demo" call to action, the Overworld/Nether converter and a quiet strip for the other panel features. The plugin, crash-doctor and MOTD previews live on /demo. */
export function PlatformFeatures({ title = "Everything you need to manage your server", subtitle = "Every tool is built into the panel, so running a Minecraft server stays simple.", lang = "en", preview }: { title?: string; subtitle?: string; lang?: Lang; preview?: boolean }) {
  const tr = (k: string) => translate(lang, k);
  const strip = PLATFORM_FEATURES.filter((f) => !TILE_IDS.includes(f.id));
  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16" data-testid="platform-features">
      <div className="mb-8 max-w-2xl">
        <div className="eyebrow mb-2">{tr("feat.eyebrow")}</div>
        <h2 className="display text-2xl sm:text-4xl">{title}</h2>
        <p className="mt-2 text-sm text-text-secondary sm:text-base">{subtitle}</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-6">
        <DemoCta lang={lang} preview={preview} />
        <Tile id="tools" icon={Wrench} title={tr("feat.tools.t")} text={tr("feat.tools.d")} className="lg:col-span-2">
          <NetherConverter lang={lang} resultTestId="nether-result" />
        </Tile>
      </div>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {strip.map((f) => {
          const Icon = CHIP_ICONS[f.icon] ?? SquareTerminal;
          return (
            <li key={f.id} className="flex min-w-0 items-start gap-3 rounded-xl border border-border-subtle bg-bg-surface p-4" data-testid={`feature-${f.id}`}>
              <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-accent-primary" />
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-text-primary">{tr(`pf.${f.id}.t`)}</h3>
                <p className="mt-0.5 text-xs leading-snug text-text-secondary">{tr(`pf.${f.id}.d`)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

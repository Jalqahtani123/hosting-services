import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, SlidersHorizontal } from "lucide-react";
import type { StoreData } from "@/lib/store-types";
import { formatMoney } from "@/lib/money";
import { monthlyPriceMinor, nvmeFor, vcpuFor } from "@/lib/plan-config";
import { packageSoldOut, packagesEnabled, sliderEnabled } from "@/lib/packages";
import { tierShortcuts } from "@/lib/tier-shortcuts";
import { translate } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";

type Item = { key: string; name: string; blurb: string; priceMinor: number; ramGb: number; vcpu: number; nvmeGb: number; players: number; href: string; soldOut?: boolean };

/** Home page plans strip: every figure is computed from the plan config (or the admin's packages), nothing is hard-coded. */
export function PlansStrip({ data, title, subtitle, preview }: { data: StoreData; title?: string; subtitle?: string; preview?: boolean }) {
  const { planConfig: cfg, capacity, settings, packages } = data;
  const lang = data.lang ?? "en";
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const custom = sliderEnabled(cfg.packageMode);
  const fromPackages: Item[] = packagesEnabled(cfg.packageMode)
    ? packages.map((p) => ({ key: p.id, name: lang === "ar" && p.nameAr ? p.nameAr : p.name, blurb: p.description, priceMinor: p.priceMinor, ramGb: p.ramGb, vcpu: p.vcpu, nvmeGb: p.storageGb, players: p.maxPlayers, href: "/plans", soldOut: packageSoldOut(p, capacity.remainingRamGb) }))
    : [];
  // the admin's own packages come first when they are enabled; the formula tiers fill in otherwise
  const items: Item[] =
    fromPackages.length > 0
      ? fromPackages
      : custom
        ? tierShortcuts(cfg, capacity.remainingRamGb).map((t) => ({
            key: t.key,
            name: lang === "ar" ? t.labelAr : t.label,
            blurb: lang === "ar" ? t.blurbAr : t.blurb,
            priceMinor: monthlyPriceMinor(t.ramGb, cfg),
            ramGb: t.ramGb,
            vcpu: vcpuFor(t.ramGb, cfg.vcpuTiers),
            nvmeGb: nvmeFor(t.ramGb, cfg),
            players: t.players,
            href: `/configure?ram=${t.ramGb}`,
          }))
        : [];
  if (items.length === 0) return null;
  const link = (href: string, className: string, children: ReactNode) =>
    preview ? <span className={className}>{children}</span> : <Link href={href} className={className}>{children}</Link>;

  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" data-testid="plans-strip" id="plans">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="eyebrow mb-2">{tr("plans.eyebrow")}</div>
          <h2 className="display text-2xl sm:text-4xl">{title}</h2>
          {subtitle && <p className="mt-2 text-sm text-zinc-400 sm:text-base">{subtitle}</p>}
        </div>
        {link("/plans", "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-zinc-300 hover:text-white", <>{translate(lang, "mode.plans")} <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" /></>)}
      </div>
      <div className="snap-tabs -mx-4 px-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:px-0 lg:grid-cols-5">
        {items.map((it) => (
          <article key={it.key} className={cn("card flex w-[16.5rem] min-w-0 flex-col p-5 sm:w-auto", it.soldOut && "opacity-60")} data-testid={`strip-plan-${it.key}`} data-soldout={it.soldOut ? "true" : undefined}>
            <h3 className="font-semibold text-white">{it.name}</h3>
            <p className="mt-0.5 min-h-8 line-clamp-2 text-xs leading-snug text-zinc-500">{it.blurb}</p>
            <div className="mt-4 flex items-baseline gap-1.5" dir="ltr">
              <span className="num text-3xl font-bold text-white">{formatMoney(it.priceMinor, settings.currency)}</span>
              <span className="text-xs text-zinc-500">{tr("cfg.perMonth")}</span>
            </div>
            <dl className="num mt-4 divide-y divide-white/5 border-t border-white/5 text-sm" dir="ltr">
              {[
                [tr("plans.ram"), `${it.ramGb} GB`],
                ["vCPU", String(it.vcpu)],
                [tr("plans.nvme"), `${it.nvmeGb} GB`],
                [tr("plans.playersLabel"), String(it.players)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-1.5">
                  <dt className="text-zinc-500">{k}</dt>
                  <dd className="text-ice">{v}</dd>
                </div>
              ))}
            </dl>
            {it.soldOut && <span className="badge mt-4 self-start bg-ember/15 text-ember">{tr("cfg.pkgSoldOut")}</span>}
            {link(it.href, cn("btn-ghost min-h-11 w-full", it.soldOut ? "mt-2" : "mt-4"), tr("plans.open"))}
          </article>
        ))}
        {custom && (
          <article className="flex w-[16.5rem] min-w-0 flex-col justify-between rounded-2xl border border-dashed border-white/15 bg-surface2/60 p-5 sm:w-auto" data-testid="strip-custom">
            <div>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.06] text-ice"><SlidersHorizontal className="h-[18px] w-[18px]" /></span>
              <h3 className="mt-4 font-semibold text-white">{tr("plans.custom")}</h3>
              <p className="mt-1 text-sm leading-snug text-zinc-400">{tr("plans.customHint")}</p>
            </div>
            {link("/configure", "btn-primary mt-6 min-h-11 w-full", tr("plans.open"))}
          </article>
        )}
      </div>
    </section>
  );
}

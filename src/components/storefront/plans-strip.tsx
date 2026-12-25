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
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16" data-testid="plans-strip" id="plans">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="eyebrow mb-2">{tr("plans.eyebrow")}</div>
          <h2 className="display text-2xl sm:text-4xl"><bdi>{title}</bdi></h2>
          {subtitle && <p className="mt-2 text-sm text-text-secondary sm:text-base"><bdi>{subtitle}</bdi></p>}
        </div>
        {link("/plans", "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-text-secondary hover:text-text-primary", <>{translate(lang, "mode.plans")} <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" /></>)}
      </div>
      <div className="relative">
      <div className="snap-tabs -mx-4 ps-4 pe-4 scroll-ps-4 scroll-pe-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:ps-0 sm:pe-0 sm:scroll-ps-0 sm:scroll-pe-0 lg:grid-cols-5">
        {items.map((it) => (
          <article key={it.key} className={cn("flex w-[16.5rem] min-w-0 flex-col rounded-xl border border-border-subtle bg-bg-surface p-5 sm:w-auto", it.soldOut && "opacity-60")} data-testid={`strip-plan-${it.key}`} data-soldout={it.soldOut ? "true" : undefined}>
            <h3 className="font-medium tracking-tight text-text-primary"><bdi>{it.name}</bdi></h3>
            <p className="mt-0.5 min-h-8 line-clamp-2 text-xs leading-snug text-text-secondary"><bdi>{it.blurb}</bdi></p>
            <div className="mt-4 flex items-baseline gap-1.5">
              <bdi dir="ltr" className="num text-3xl font-semibold text-text-primary">{formatMoney(it.priceMinor, settings.currency)}</bdi>
              <span className="text-xs text-text-secondary">{tr("cfg.perMonth")}</span>
            </div>
            <dl className="num mt-4 divide-y divide-border-subtle border-t border-border-subtle text-sm">
              {[
                [tr("plans.ram"), `${it.ramGb} GB`],
                ["vCPU", String(it.vcpu)],
                [tr("plans.nvme"), `${it.nvmeGb} GB`],
                [tr("plans.playersLabel"), String(it.players)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-1.5">
                  <dt className="text-text-secondary">{k}</dt>
                  <dd className="text-text-primary"><bdi dir="ltr">{v}</bdi></dd>
                </div>
              ))}
            </dl>
            {it.soldOut && <span className="badge mt-4 self-start bg-status-pending/15 text-status-pending">{tr("cfg.pkgSoldOut")}</span>}
            {link(it.href, cn("btn-ghost min-h-11 w-full", it.soldOut ? "mt-2" : "mt-4"), tr("plans.open"))}
          </article>
        ))}
        {custom && (
          <article className="flex w-[16.5rem] min-w-0 flex-col justify-between rounded-xl border border-dashed border-border-strong p-5 sm:w-auto" data-testid="strip-custom">
            <div>
              <SlidersHorizontal className="h-4 w-4 text-text-muted" />
              <h3 className="mt-4 font-medium tracking-tight text-text-primary">{tr("plans.custom")}</h3>
              <p className="mt-1 text-sm leading-snug text-text-secondary">{tr("plans.customHint")}</p>
            </div>
            {link("/configure", "btn-primary mt-6 min-h-11 w-full", tr("plans.open"))}
          </article>
        )}
      </div>
      <span aria-hidden data-testid="plans-scroll-fade" className="pointer-events-none absolute inset-y-0 -end-4 w-4 bg-gradient-to-l from-bg-canvas to-transparent rtl:bg-gradient-to-r sm:hidden" />
      </div>
    </section>
  );
}

"use client";

import { PlatformFeatures } from "./platform-features";
import { PingChip } from "./ping-chip";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronDown, MessageCircle, Sparkles, Info, AlertTriangle, PartyPopper } from "lucide-react";
import { HOME_HIDDEN_TYPES, type HomepageSection } from "@/lib/sections";
import type { StoreData } from "@/lib/store-types";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import { localizeSections, translate } from "@/lib/i18n-dict";
import { NetworkShowcaseSection } from "./network-showcase";
import { NetworkStatusPill } from "./network-status-pill";
import { networkPill } from "@/lib/network-pill";
import { OrderSummaryCard, RamSlider, WorkloadChips } from "@/components/order/ram-picker";
import { clampRam } from "@/lib/plan-config";
import { CapacityBadge } from "./capacity-badge";
import { WaitlistForm } from "./waitlist-form";

type Ctx = StoreData & { preview?: boolean };

const tr = (ctx: Ctx, key: string, vars?: Record<string, string | number>) => translate(ctx.lang ?? "en", key, vars);

function Cta({ href, children, className, preview }: { href: string; children: ReactNode; className: string; preview?: boolean }) {
  if (preview) return <span className={cn(className, "cursor-default")}>{children}</span>;
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

function SectionTitle({ title, subtitle }: { title?: string; subtitle?: string }) {
  if (!title && !subtitle) return null;
  return (
    <div className="mx-auto mb-8 max-w-2xl text-center">
      {title && <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{title}</h2>}
      {subtitle && <p className="mt-3 text-zinc-400">{subtitle}</p>}
    </div>
  );
}

function HeroBanner({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  const p = s.props;
  return (
    <section
      className="relative overflow-hidden border-b border-white/5"
      style={p.backgroundImage ? { backgroundImage: `linear-gradient(rgba(9,9,11,.75), #09090b), url(${p.backgroundImage})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-brand/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-80 w-80 rounded-full bg-accent/20 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-6 py-24 text-center sm:py-32">
        <CapacityBadge capacity={ctx.capacity} className="mb-3" lang={ctx.lang} />
        <div className="mb-6 flex justify-center"><PingChip lang={ctx.lang ?? "en"} /></div>
        <NetworkStatusPill modes={ctx.network} lang={ctx.lang} preview={ctx.preview} className="mb-6" />
        <h1 className="mx-auto max-w-4xl text-4xl font-black tracking-tight text-white sm:text-6xl">{p.title}</h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-zinc-300">{p.subtitle}</p>
        {ctx.capacity.outOfStock ? (
          <div className="mt-10">
            <WaitlistForm capacity={ctx.capacity} preview={ctx.preview} lang={ctx.lang} />
          </div>
        ) : (
        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          {p.ctaText && (
            <Cta preview={ctx.preview} href={p.ctaHref || "/plans"} className="btn-primary px-6 py-3 text-base">
              {p.ctaText}
            </Cta>
          )}
          {p.secondaryText && (
            <Cta preview={ctx.preview} href={p.secondaryHref || "/configure"} className="btn-ghost px-6 py-3 text-base">
              {p.secondaryText}
            </Cta>
          )}
        </div>
        )}
      </div>
    </section>
  );
}

function AnnouncementBar({ s }: { s: HomepageSection }) {
  const tone = s.props.tone ?? "info";
  const Icon = tone === "success" ? PartyPopper : tone === "warning" ? AlertTriangle : Info;
  const body = (
    <span className="inline-flex items-center gap-2">
      <Icon className="h-4 w-4" /> {s.props.text}
    </span>
  );
  return (
    <div
      className={cn(
        "px-4 py-2 text-center text-sm font-medium",
        tone === "success" && "bg-brand text-zinc-950",
        tone === "warning" && "bg-amber-500 text-zinc-950",
        tone === "info" && "bg-accent text-white",
      )}
    >
      {s.props.link ? (
        <a href={s.props.link} className="underline-offset-2 hover:underline">
          {body}
        </a>
      ) : (
        body
      )}
    </div>
  );
}

function LiveCapacityBanner({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  const c = ctx.capacity;
  const usedRam = c.maxRamGb - c.remainingRamGb;
  return (
    <section className="mx-auto max-w-6xl px-6 py-12">
      <div className="card card-pad grid gap-6 md:grid-cols-3 md:items-center">
        <div>
          <h3 className="text-xl font-bold text-white">{s.props.title}</h3>
          <p className="mt-1 text-sm text-zinc-400">{s.props.subtitle}</p>
        </div>
        {[
          { label: tr(ctx, "cap.spots"), used: c.spotsUsed, max: c.spotsMax, unit: "", free: c.spotsRemaining },
          { label: tr(ctx, "cap.ramPool"), used: usedRam, max: c.maxRamGb, unit: " GB", free: c.remainingRamGb },
        ].map((m) => (
          <div key={m.label}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="text-zinc-300">{m.label}</span>
              <span className={cn("font-mono font-semibold", m.free === 0 ? "text-red-400" : "text-brand")}>
                {tr(ctx, "cap.free", { n: m.free, unit: m.unit })}
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-brand to-accent" style={{ width: `${m.max ? Math.min(100, (m.used / m.max) * 100) : 100}%` }} />
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              {tr(ctx, "cap.inUse", { used: m.used, max: m.max, unit: m.unit })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function NetworkShowcase({ s, ctx, heroHasIp }: { s: HomepageSection; ctx: Ctx; heroHasIp: boolean }) {
  return <NetworkShowcaseSection modes={ctx.network} lang={ctx.lang} title={s.props.title} subtitle={s.props.subtitle} preview={ctx.preview} hideMainCopy={heroHasIp} />;
}

function CustomRamBuilder({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  const cfg = ctx.planConfig;
  const available = ctx.capacity.remainingRamGb;
  const [ram, setRam] = useState(() => clampRam(4, cfg, available));
  const blocked = ctx.capacity.outOfStock || available < cfg.minRamGb;
  if (blocked) {
    return (
      <section id="configurator" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" data-testid="custom-ram-builder">
        <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
        <WaitlistForm capacity={ctx.capacity} preview={ctx.preview} lang={ctx.lang} />
      </section>
    );
  }
  if (cfg.packageMode === "PACKAGES_ONLY") {
    return (
      <section id="configurator" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" data-testid="custom-ram-builder">
        <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
        <div className="text-center">
          <Cta preview={ctx.preview} href="/plans" className="btn-primary px-8 py-3">{tr(ctx, "cfg.continue")}</Cta>
        </div>
      </section>
    );
  }
  return (
    <section id="configurator" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" data-testid="custom-ram-builder">
      <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
      <div className="grid gap-6 md:grid-cols-[1fr_340px]">
        <div className="card card-pad min-w-0 space-y-6">
          <RamSlider cfg={cfg} available={available} value={ram} onChange={setRam} lang={ctx.lang} disabled={blocked} />
          <WorkloadChips cfg={cfg} available={available} value={ram} onChange={setRam} lang={ctx.lang} />
          {ctx.capacity.outOfStock && <WaitlistForm capacity={ctx.capacity} preview={ctx.preview} lang={ctx.lang} />}
        </div>
        <OrderSummaryCard cfg={cfg} ram={ram} currency={ctx.settings.currency} lang={ctx.lang}>
          {blocked ? (
            <span className="btn-ghost w-full cursor-not-allowed opacity-70">{tr(ctx, "cfg.noCapacity")}</span>
          ) : (
            <Cta preview={ctx.preview} href={`/configure?ram=${ram}`} className="btn-primary w-full py-3">
              {tr(ctx, "cfg.continue")}
            </Cta>
          )}
        </OrderSummaryCard>
      </div>
    </section>
  );
}

function GamePresetsShowcase({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ctx.presets.map((p) => (
          <Cta
            key={p.id}
            preview={ctx.preview}
            href={`/configure?preset=${p.id}`}
            className="card group flex items-start gap-4 p-5 transition hover:border-brand/50 hover:bg-zinc-900"
          >
            <span className="text-4xl">{p.icon}</span>
            <span className="min-w-0">
              <span className="block font-bold text-white group-hover:text-brand">{p.name}</span>
              <span className="mt-0.5 block text-sm text-zinc-400">{p.description}</span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                <span className="badge bg-white/10 text-zinc-200">{SOFTWARE_INFO[p.software as keyof typeof SOFTWARE_INFO]?.label ?? p.software} {p.version}</span>
                <span className="badge bg-white/10 text-zinc-200">{p.recommendedRamGb} GB+</span>
                {p.itemCount > 0 && <span className="badge bg-brand/15 text-brand">{tr(ctx, "preset.addons", { n: p.itemCount })}</span>}
              </span>
            </span>
          </Cta>
        ))}
      </div>
    </section>
  );
}

function FaqAccordion({ s }: { s: HomepageSection }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="mx-auto max-w-3xl px-6 py-16">
      <SectionTitle title={s.props.title} />
      <div className="space-y-3">
        {(s.props.items ?? []).map((item, i) => (
          <div key={i} className="card overflow-hidden">
            <button className="flex w-full items-center justify-between px-5 py-4 text-start font-semibold text-white" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
              {item.q}
              <ChevronDown className={cn("h-5 w-5 transition", open === i && "rotate-180")} />
            </button>
            {open === i && <div className="px-5 pb-5 text-sm text-zinc-300">{item.a}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}

function DiscordCommunityCta({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#5865F2] to-accent p-10 text-center">
        <Sparkles className="absolute right-8 top-8 h-10 w-10 text-white/30" />
        <h2 className="text-3xl font-black text-white">{s.props.title}</h2>
        <p className="mx-auto mt-2 max-w-xl text-white/80">{s.props.subtitle}</p>
        {ctx.settings.discordInviteUrl && (
          <a
            href={ctx.preview ? undefined : ctx.settings.discordInviteUrl}
            target="_blank"
            rel="noreferrer"
            className="btn mt-6 bg-white px-6 py-3 text-base text-[#5865F2] hover:bg-zinc-100"
          >
            <MessageCircle className="h-5 w-5" /> {s.props.buttonText || tr(ctx, "discord.join")}
          </a>
        )}
      </div>
    </section>
  );
}

function renderSection(s: HomepageSection, props: Ctx, heroHasIp: boolean) {
  switch (s.type) {
    case "HeroBanner":
      return <HeroBanner key={s.id} s={s} ctx={props} />;
    case "NetworkShowcase":
      return <NetworkShowcase key={s.id} s={s} ctx={props} heroHasIp={heroHasIp} />;
    case "CustomRamBuilder":
      return <CustomRamBuilder key={s.id} s={s} ctx={props} />;
    case "PlatformFeatures":
      return <PlatformFeatures key={s.id} title={s.props.title} subtitle={s.props.subtitle} />;
    case "AnnouncementBar":
      return <AnnouncementBar key={s.id} s={s} />;
    case "LiveCapacityBanner":
      return <LiveCapacityBanner key={s.id} s={s} ctx={props} />;
    case "GamePresetsShowcase":
      return <GamePresetsShowcase key={s.id} s={s} ctx={props} />;
    case "FaqAccordion":
      return <FaqAccordion key={s.id} s={s} />;
    case "DiscordCommunityCta":
      return <DiscordCommunityCta key={s.id} s={s} ctx={props} />;
  }
}

export function StorefrontSections(props: Ctx) {
  const visible = localizeSections(props.settings.homepageSections, props.settings.homepageSectionsAr, props.lang ?? "en").filter((s) => s.visible && !HOME_HIDDEN_TYPES.includes(s.type));
  // the hero's network pill carries the join IP, so the showcase header below it doesn't repeat it
  const heroHasIp = visible.some((s) => s.type === "HeroBanner") && !!networkPill(props.network)?.address;
  return <>{visible.map((s) => renderSection(s, props, heroHasIp))}</>;
}

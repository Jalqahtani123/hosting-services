"use client";

import { PlatformFeatures } from "./platform-features";
import { PlansStrip } from "./plans-strip";
import { PingChip } from "./ping-chip";
import { LtrText } from "./ltr-text";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronDown, HardDrive, LayoutDashboard, Gauge, MessageCircle, Info, AlertTriangle, PartyPopper, Zap, PlayCircle } from "lucide-react";
import { HOME_HIDDEN_TYPES, TRUST_NOTE_MAX, type HomepageSection } from "@/lib/sections";
import type { StoreData } from "@/lib/store-types";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import { localizeSections, translate } from "@/lib/i18n-dict";
import { NetworkShowcaseSection } from "./network-showcase";
import { NetworkStatusPill } from "./network-status-pill";
import { networkPill } from "@/lib/network-pill";
import { OrderSummaryCard, RamSlider, WorkloadChips } from "@/components/order/ram-picker";
import { clampRam } from "@/lib/plan-config";
import { CapacityBadge, inUseLine } from "./capacity-badge";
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
    <div className="mb-8 max-w-2xl">
      {title && <h2 className="display text-2xl sm:text-4xl"><bdi>{title}</bdi></h2>}
      {subtitle && <p className="mt-2 text-sm text-zinc-400 sm:text-base"><bdi>{subtitle}</bdi></p>}
    </div>
  );
}

/** Plain hardware facts the site already states elsewhere; no figures are invented here. */
const TRUST_BADGES = [
  { icon: HardDrive, key: "trust.nvme" },
  { icon: Gauge, key: "trust.edge" },
  { icon: Zap, key: "trust.instant" },
  { icon: LayoutDashboard, key: "trust.panel" },
] as const;

/** "Hosted in {region}" from the primary online node (falls back to the static copy) and, only with >= 7 days of samples, the measured uptime. */
function EdgeSubLines({ ctx }: { ctx: Ctx }) {
  const lang = ctx.lang ?? "en";
  const h = ctx.hosting;
  const up = h?.uptime;
  return (
    <>
      <div className="text-xs text-zinc-400">{h?.region ? <LtrText lang={lang} k="trust.hostedIn" vars={{ region: h.region }} /> : tr(ctx, "trust.edge.h")}</div>
      {up && (
        <div className="text-xs text-zinc-400" data-testid="trust-uptime">
          <LtrText lang={lang} k={up.days <= 10 ? "trust.uptime.few" : "trust.uptime"} vars={{ pct: up.pct.toFixed(1), days: up.days }} />
        </div>
      )}
    </>
  );
}

/** Clearly illustrative panel preview (static sample numbers); nothing here is live data. */
function HeroPanelPreview({ ctx }: { ctx: Ctx }) {
  const rows = [
    ["CPU", "38%", 38],
    ["RAM", "3.1 / 6 GB", 52],
    ["TPS", "20.0", 100],
  ] as const;
  return (
    <div className="glass-violet overflow-hidden" aria-hidden data-testid="hero-panel-preview">
      <div className="flex items-center justify-between border-b border-violet-300/15 px-4 py-2.5">
        <span className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200">
          <span className="dot-live" /> {tr(ctx, "net.online")}
        </span>
        <span className="eyebrow !text-[10px]">{tr(ctx, "hero.sample")}</span>
      </div>
      <div className="grid grid-cols-3 gap-px bg-violet-200/[0.12]">
        {rows.map(([k, v, pct]) => (
          <div key={k} className="bg-[#0c0816]/55 px-3 py-3" dir="ltr">
            <div className="eyebrow !text-[10px]">{k}</div>
            <div className="num mt-1 text-sm font-medium text-white">{v}</div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-violet-200/15"><div className="h-full rounded-full bg-violet-300" style={{ width: `${pct}%` }} /></div>
          </div>
        ))}
      </div>
      <pre className="num overflow-hidden whitespace-pre-wrap bg-[#0c0816]/40 px-4 py-3 text-[11px] leading-relaxed text-zinc-400" dir="ltr">
        <span className="text-violet-300/85">[12:00:01]</span> Done (3.2s)! For help, type &quot;help&quot;{"\n"}
        <span className="text-violet-300/85">[12:00:14]</span> Steve joined the game{"\n"}
        <span className="text-violet-300/85">[12:00:15]</span> <span className="text-zinc-300">Players: 12 / 40</span>
      </pre>
    </div>
  );
}

function HeroBanner({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  const p = s.props;
  // the admin live preview sits inside a page that already has its own h1
  const Title = ctx.preview ? "h2" : "h1";
  const trustNote = typeof p.trustNote === "string" ? p.trustNote.trim().slice(0, TRUST_NOTE_MAX) : "";
  return (
    <section
      className="relative overflow-hidden border-b border-white/[0.08]"
      style={p.backgroundImage ? { backgroundImage: `linear-gradient(rgba(9,10,14,.8), #090a0e), url(${p.backgroundImage})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
        style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)", backgroundSize: "44px 44px" }}
      />
      {/* static ambient violet glow behind the hero; decorative, clipped by the section's overflow-hidden */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: "radial-gradient(60% 55% at 50% 0%, rgba(124,58,237,0.22), transparent 70%), radial-gradient(45% 50% at 88% 35%, rgba(79,70,229,0.12), transparent 70%)" }}
      />
      <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-14 sm:px-6 sm:pb-14 sm:pt-24">
        <div className="grid items-center gap-10 lg:grid-cols-[1.25fr_1fr]">
        <div className="min-w-0">
        <NetworkStatusPill modes={ctx.network} lang={ctx.lang} preview={ctx.preview} className="mb-6" />
        <Title className="display max-w-3xl text-4xl sm:text-6xl"><bdi>{p.title}</bdi></Title>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-400 sm:text-lg"><bdi>{p.subtitle}</bdi></p>
        {ctx.capacity.outOfStock ? (
          <div className="mt-8 max-w-xl">
            <WaitlistForm preview={ctx.preview} lang={ctx.lang} />
          </div>
        ) : (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {p.ctaText && (
              <Cta preview={ctx.preview} href={p.ctaHref || "/configure"} className="btn-violet min-h-12 px-6 text-base">
                {p.ctaText}
              </Cta>
            )}
            {p.secondaryText && (
              <Cta preview={ctx.preview} href={p.secondaryHref || "/plans"} className="btn-violet-ghost min-h-12 px-6 text-base">
                {p.secondaryText}
              </Cta>
            )}
            <Cta preview={ctx.preview} href="/demo" className="btn-violet-ghost min-h-12 gap-2 px-6 text-base">
              <PlayCircle className="h-5 w-5" /> {tr(ctx, "demo.try")}
            </Cta>
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <CapacityBadge capacity={ctx.capacity} lang={ctx.lang} />
          <PingChip lang={ctx.lang ?? "en"} />
        </div>
        </div>
        <HeroPanelPreview ctx={ctx} />
        </div>
        <ul className="glass-violet mt-10 grid grid-cols-2 gap-px overflow-hidden lg:grid-cols-4" data-testid="trust-badges">
          {TRUST_BADGES.map((b) => (
            <li key={b.key} className="flex min-w-0 items-center gap-3 bg-[#0c0816]/55 px-4 py-3.5">
              <b.icon className="h-4 w-4 shrink-0 text-violet-300" />
              <div className="min-w-0">
                <div className="text-sm font-medium leading-tight text-white">{tr(ctx, b.key)}</div>
                {b.key === "trust.edge" ? <EdgeSubLines ctx={ctx} /> : <div className="text-xs text-zinc-400">{tr(ctx, `${b.key}.h`)}</div>}
              </div>
            </li>
          ))}
        </ul>
        {trustNote && (
          <p className="mt-3 text-xs text-zinc-400 sm:text-sm" data-testid="trust-note"><bdi>{trustNote}</bdi></p>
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
      <Icon className="h-4 w-4" /> <bdi>{s.props.text}</bdi>
    </span>
  );
  return (
    <div
      className={cn(
        "px-4 py-2 text-center text-sm font-medium",
        tone === "success" && "border-b border-violet-300/15 bg-violet-400/[0.08] text-zinc-100",
        tone === "warning" && "bg-amber-500 text-zinc-950",
        tone === "info" && "border-b border-violet-300/15 bg-violet-400/[0.08] text-zinc-100",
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
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="glass-violet card-pad grid gap-6 md:grid-cols-3 md:items-center">
        <div>
          <h3 className="text-xl font-medium tracking-tight text-white"><bdi>{s.props.title}</bdi></h3>
          <p className="mt-1 text-sm text-zinc-400"><bdi>{s.props.subtitle}</bdi></p>
        </div>
        {[
          { label: tr(ctx, "cap.spots"), used: c.spotsUsed, max: c.spotsMax, unit: "", free: c.spotsRemaining },
          { label: tr(ctx, "cap.ramPool"), used: usedRam, max: c.maxRamGb, unit: " GB", free: c.remainingRamGb },
        ].map((m) => (
          <div key={m.label}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="text-zinc-300">{m.label}</span>
              <span className={cn("font-mono font-semibold", m.free === 0 ? "text-red-400" : "text-white")}>
                {tr(ctx, "cap.free", { n: m.free, unit: m.unit })}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-violet-200/15">
              <div className="h-full rounded-full bg-violet-300" style={{ width: `${m.max ? Math.min(100, (m.used / m.max) * 100) : 100}%` }} />
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              {inUseLine(m.used, m.max, m.unit, ctx.lang ?? "en")}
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
        <WaitlistForm preview={ctx.preview} lang={ctx.lang} />
      </section>
    );
  }
  if (cfg.packageMode === "PACKAGES_ONLY") {
    return (
      <section id="configurator" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" data-testid="custom-ram-builder">
        <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
        <div className="text-center">
          <Cta preview={ctx.preview} href="/plans" className="btn-violet px-8 py-3">{tr(ctx, "cfg.continue")}</Cta>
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
        </div>
        <OrderSummaryCard cfg={cfg} ram={ram} currency={ctx.settings.currency} lang={ctx.lang}>
          {blocked ? (
            <span className="btn-ghost w-full cursor-not-allowed opacity-70">{tr(ctx, "cfg.noCapacity")}</span>
          ) : (
            <Cta preview={ctx.preview} href={`/configure?ram=${ram}`} className="btn-violet w-full py-3">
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
      <div className="grid divide-y divide-white/[0.06] border-y border-white/[0.08] md:grid-cols-2 md:gap-x-10">
        {ctx.presets.map((p) => (
          <Cta
            key={p.id}
            preview={ctx.preview}
            href={`/configure?preset=${p.id}`}
            className="group flex items-start gap-4 py-4 transition-colors duration-150 hover:bg-white/[0.02]"
          >
            <span className="text-2xl">{p.icon}</span>
            <span className="min-w-0">
              <span className="block font-medium text-white"><bdi>{p.name}</bdi></span>
              <span className="mt-0.5 block text-sm text-zinc-400"><bdi>{p.description}</bdi></span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                <span className="badge bg-white/10 text-zinc-200 sf:border sf:border-indigo-300/20 sf:bg-indigo-400/10 sf:text-indigo-100">{SOFTWARE_INFO[p.software as keyof typeof SOFTWARE_INFO]?.label ?? p.software} {p.version}</span>
                <span className="badge bg-white/10 text-zinc-200 sf:border sf:border-indigo-300/20 sf:bg-indigo-400/10 sf:text-indigo-100">{p.recommendedRamGb} GB+</span>
                {p.itemCount > 0 && <span className="badge bg-white/10 text-zinc-200 sf:border sf:border-indigo-300/20 sf:bg-indigo-400/10 sf:text-indigo-100">{tr(ctx, "preset.addons", { n: p.itemCount })}</span>}
              </span>
            </span>
          </Cta>
        ))}
      </div>
    </section>
  );
}

function FaqAccordion({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
        <div>
          <div className="eyebrow mb-2">{tr(ctx, "faq.eyebrow")}</div>
          <h2 className="display text-2xl sm:text-4xl"><bdi>{s.props.title}</bdi></h2>
          <p className="mt-3 hidden max-w-xs text-sm text-zinc-400 lg:block">{tr(ctx, "faq.more")}</p>
        </div>
        <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {(s.props.items ?? []).map((item, i) => (
            <div key={i}>
              <button
                type="button"
                className="flex min-h-14 w-full items-center justify-between gap-4 px-1 py-3 text-start font-medium text-white transition-colors duration-150 hover:bg-white/[0.02]"
                onClick={() => setOpen(open === i ? null : i)}
                aria-expanded={open === i}
                aria-controls={`faq-panel-${i}`}
              >
                <span className="min-w-0"><bdi>{item.q}</bdi></span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-zinc-400", open === i && "rotate-180")} />
              </button>
              {open === i && <div id={`faq-panel-${i}`} className="px-1 pb-5 text-sm leading-relaxed text-white/58"><bdi>{item.a}</bdi></div>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function DiscordCommunityCta({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="flex flex-col items-start justify-between gap-5 border-y border-white/[0.08] py-8 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h2 className="display text-xl sm:text-2xl"><bdi>{s.props.title}</bdi></h2>
          <p className="mt-1 max-w-xl text-sm text-zinc-400"><bdi>{s.props.subtitle}</bdi></p>
        </div>
        {ctx.settings.discordInviteUrl && (
          <a
            href={ctx.preview ? undefined : ctx.settings.discordInviteUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost min-h-11 shrink-0 px-5"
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
      return <PlatformFeatures key={s.id} title={s.props.title} subtitle={s.props.subtitle} lang={props.lang} preview={props.preview} />;
    case "PlansStrip":
      return <PlansStrip key={s.id} data={props} title={s.props.title} subtitle={s.props.subtitle} preview={props.preview} />;
    case "AnnouncementBar":
      return <AnnouncementBar key={s.id} s={s} />;
    case "LiveCapacityBanner":
      return <LiveCapacityBanner key={s.id} s={s} ctx={props} />;
    case "GamePresetsShowcase":
      return <GamePresetsShowcase key={s.id} s={s} ctx={props} />;
    case "FaqAccordion":
      return <FaqAccordion key={s.id} s={s} ctx={props} />;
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

"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Cpu, Database, HardDrive, MemoryStick, Archive, Check, MessageCircle, Sparkles, Info, AlertTriangle, PartyPopper } from "lucide-react";
import type { HomepageSection } from "@/lib/sections";
import type { StoreData, StorePlan } from "@/lib/store-types";
import { formatMoney } from "@/lib/money";
import { customPrice } from "@/lib/pricing";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import { Slider } from "@/components/ui/primitives";
import { CapacityBadge } from "./capacity-badge";
import { WaitlistForm } from "./waitlist-form";

type Ctx = StoreData & { preview?: boolean };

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
        <CapacityBadge capacity={ctx.capacity} className="mb-6" />
        <h1 className="mx-auto max-w-4xl text-4xl font-black tracking-tight text-white sm:text-6xl">{p.title}</h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-zinc-300">{p.subtitle}</p>
        {ctx.capacity.outOfStock ? (
          <div className="mt-10">
            <WaitlistForm capacity={ctx.capacity} preview={ctx.preview} />
          </div>
        ) : (
        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          {p.ctaText && (
            <Cta preview={ctx.preview} href={p.ctaHref || "#plans"} className="btn-primary px-6 py-3 text-base">
              {p.ctaText}
            </Cta>
          )}
          {p.secondaryText && (
            <Cta preview={ctx.preview} href={p.secondaryHref || "#configurator"} className="btn-ghost px-6 py-3 text-base">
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
          { label: "Hosting spots", used: c.spotsUsed, max: c.spotsMax, unit: "", free: c.spotsRemaining },
          { label: "RAM pool", used: usedRam, max: c.maxRamGb, unit: " GB", free: c.remainingRamGb },
        ].map((m) => (
          <div key={m.label}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="text-zinc-300">{m.label}</span>
              <span className={cn("font-mono font-semibold", m.free === 0 ? "text-red-400" : "text-brand")}>
                {m.free}
                {m.unit} free
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-brand to-accent" style={{ width: `${m.max ? Math.min(100, (m.used / m.max) * 100) : 100}%` }} />
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              {m.used}
              {m.unit} of {m.max}
              {m.unit} in use
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function PlanCard({ plan, ctx, onSelect, selected }: { plan: StorePlan; ctx: Ctx; onSelect?: () => void; selected?: boolean }) {
  const c = ctx.capacity;
  const disabled = c.outOfStock || plan.ramGb > c.remainingRamGb;
  const reason = c.spotsRemaining === 0 ? "Currently full" : c.outOfStock ? "Out of stock" : plan.ramGb > c.remainingRamGb ? `Only ${c.remainingRamGb} GB RAM left` : null;
  const action = disabled ? (
    <span className="btn-ghost w-full cursor-not-allowed opacity-60">{reason}</span>
  ) : onSelect ? (
    <button type="button" onClick={onSelect} className={cn("w-full", selected ? "btn-primary" : "btn-ghost")}>
      {selected ? "Selected" : "Select plan"}
    </button>
  ) : (
    <Cta preview={ctx.preview} href={`/order?plan=${plan.slug}`} className={cn("w-full", plan.highlight ? "btn-primary" : "btn-ghost")}>
      Order now
    </Cta>
  );
  return (
    <div
      className={cn(
        "card relative flex flex-col p-6 transition",
        plan.highlight && "border-brand/60 shadow-[0_0_40px_-12px_var(--brand)]",
        selected && "ring-2 ring-brand",
        disabled && "opacity-60",
      )}
    >
      {plan.badge && <span className="badge absolute -top-3 left-6 bg-brand px-3 py-1 text-zinc-950">{plan.badge}</span>}
      <h3 className="text-xl font-bold text-white">{plan.name}</h3>
      {plan.tagline && <p className="mt-1 text-sm text-zinc-400">{plan.tagline}</p>}
      <div className="mt-5 flex items-baseline gap-1">
        <span className="text-4xl font-black text-white">{formatMoney(plan.price, ctx.settings.currency)}</span>
        <span className="text-sm text-zinc-400">/mo</span>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 text-zinc-200"><MemoryStick className="h-4 w-4 text-brand" />{plan.ramGb} GB RAM</span>
        <span className="inline-flex items-center gap-1.5 text-zinc-200"><Cpu className="h-4 w-4 text-brand" />{plan.cpuCores} vCPU</span>
        <span className="inline-flex items-center gap-1.5 text-zinc-200"><HardDrive className="h-4 w-4 text-brand" />{plan.storageGb} GB NVMe</span>
        <span className="inline-flex items-center gap-1.5 text-zinc-200"><Archive className="h-4 w-4 text-brand" />{plan.backupSlots} backups</span>
      </div>
      <ul className="mt-5 flex-1 space-y-2 text-sm text-zinc-300">
        {plan.features.map((f, i) => (
          <li key={i} className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" /> {f}
          </li>
        ))}
      </ul>
      <div className="mt-6">{action}</div>
    </div>
  );
}

function PlanCardsGrid({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  return (
    <section id="plans" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
      <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
      {ctx.capacity.outOfStock && (
        <div className="mb-8">
          <WaitlistForm capacity={ctx.capacity} preview={ctx.preview} />
        </div>
      )}
      {ctx.plans.length === 0 ? (
        <p className="text-center text-zinc-500">No plans are available right now.</p>
      ) : (
        <div className={cn("grid gap-6 sm:grid-cols-2", ctx.plans.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
          {ctx.plans.map((p) => (
            <PlanCard key={p.id} plan={p} ctx={ctx} />
          ))}
        </div>
      )}
    </section>
  );
}

export type CustomSpec = { ramGb: number; cpuCores: number; storageGb: number; databases: number; backupSlots: number };

export function ResourceSliders({ spec, onChange, ctx }: { spec: CustomSpec; onChange: (s: CustomSpec) => void; ctx: Ctx }) {
  const st = ctx.settings;
  const maxRam = Math.max(1, ctx.capacity.remainingRamGb);
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Slider label="RAM" suffix=" GB" min={1} max={maxRam} value={spec.ramGb} onChange={(v) => onChange({ ...spec, ramGb: v })} disabled={ctx.capacity.outOfStock} />
      <Slider label="vCPU cores" min={1} max={st.maxCpuCores} value={spec.cpuCores} onChange={(v) => onChange({ ...spec, cpuCores: v })} />
      <Slider label="NVMe storage" suffix=" GB" min={10} step={10} max={st.maxStorageGb} value={spec.storageGb} onChange={(v) => onChange({ ...spec, storageGb: v })} />
      <Slider label="MySQL databases" min={0} max={st.maxDatabases} value={spec.databases} onChange={(v) => onChange({ ...spec, databases: v })} />
      <Slider label="Backup slots" min={0} max={st.maxBackupSlots} value={spec.backupSlots} onChange={(v) => onChange({ ...spec, backupSlots: v })} />
      <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-zinc-400">
        RAM is capped at the <span className="font-semibold text-brand">{ctx.capacity.remainingRamGb} GB</span> currently free in the pool.
      </div>
    </div>
  );
}

function CustomSliderConfigurator({ s, ctx }: { s: HomepageSection; ctx: Ctx }) {
  const [spec, setSpec] = useState<CustomSpec>({ ramGb: Math.min(4, Math.max(1, ctx.capacity.remainingRamGb)), cpuCores: 2, storageGb: 30, databases: 1, backupSlots: 2 });
  const price = useMemo(() => customPrice(spec, ctx.settings), [spec, ctx.settings]);
  const href = `/order?ram=${spec.ramGb}&cpu=${spec.cpuCores}&storage=${spec.storageGb}&db=${spec.databases}&backups=${spec.backupSlots}`;
  return (
    <section id="configurator" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
      <SectionTitle title={s.props.title} subtitle={s.props.subtitle} />
      <div className="card grid gap-8 p-6 md:grid-cols-[1fr_280px]">
        <ResourceSliders spec={spec} onChange={setSpec} ctx={ctx} />
        <div className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-brand/20 to-accent/20 p-6">
          <div>
            <div className="text-sm text-zinc-300">Your server</div>
            <div className="mt-1 text-4xl font-black text-white">{formatMoney(price, ctx.settings.currency)}</div>
            <div className="text-sm text-zinc-400">per month</div>
            <ul className="mt-4 space-y-1 text-sm text-zinc-200">
              <li className="flex items-center gap-2"><MemoryStick className="h-4 w-4" />{spec.ramGb} GB RAM</li>
              <li className="flex items-center gap-2"><Cpu className="h-4 w-4" />{spec.cpuCores} vCPU</li>
              <li className="flex items-center gap-2"><HardDrive className="h-4 w-4" />{spec.storageGb} GB NVMe</li>
              <li className="flex items-center gap-2"><Database className="h-4 w-4" />{spec.databases} databases</li>
              <li className="flex items-center gap-2"><Archive className="h-4 w-4" />{spec.backupSlots} backups</li>
            </ul>
          </div>
          {ctx.capacity.outOfStock ? (
            <span className="btn-ghost mt-6 cursor-not-allowed opacity-70">{ctx.capacity.spotsRemaining === 0 ? "Currently full — join the waitlist" : "Out of Stock / Waitlist"}</span>
          ) : (
            <Cta preview={ctx.preview} href={href} className="btn-primary mt-6">
              Configure & deploy
            </Cta>
          )}
        </div>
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
            href={`/order?preset=${p.id}`}
            className="card group flex items-start gap-4 p-5 transition hover:border-brand/50 hover:bg-zinc-900"
          >
            <span className="text-4xl">{p.icon}</span>
            <span className="min-w-0">
              <span className="block font-bold text-white group-hover:text-brand">{p.name}</span>
              <span className="mt-0.5 block text-sm text-zinc-400">{p.description}</span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                <span className="badge bg-white/10 text-zinc-200">{SOFTWARE_INFO[p.software as keyof typeof SOFTWARE_INFO]?.label ?? p.software} {p.version}</span>
                <span className="badge bg-white/10 text-zinc-200">{p.recommendedRamGb} GB+</span>
                {p.itemCount > 0 && <span className="badge bg-brand/15 text-brand">{p.itemCount} add-ons</span>}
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
            <button className="flex w-full items-center justify-between px-5 py-4 text-left font-semibold text-white" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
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
            <MessageCircle className="h-5 w-5" /> {s.props.buttonText || "Join Discord"}
          </a>
        )}
      </div>
    </section>
  );
}

export function StorefrontSections(props: Ctx) {
  return (
    <>
      {props.settings.homepageSections
        .filter((s) => s.visible)
        .map((s) => {
          switch (s.type) {
            case "HeroBanner":
              return <HeroBanner key={s.id} s={s} ctx={props} />;
            case "AnnouncementBar":
              return <AnnouncementBar key={s.id} s={s} />;
            case "LiveCapacityBanner":
              return <LiveCapacityBanner key={s.id} s={s} ctx={props} />;
            case "PlanCardsGrid":
              return <PlanCardsGrid key={s.id} s={s} ctx={props} />;
            case "CustomSliderConfigurator":
              return <CustomSliderConfigurator key={s.id} s={s} ctx={props} />;
            case "GamePresetsShowcase":
              return <GamePresetsShowcase key={s.id} s={s} ctx={props} />;
            case "FaqAccordion":
              return <FaqAccordion key={s.id} s={s} />;
            case "DiscordCommunityCta":
              return <DiscordCommunityCta key={s.id} s={s} ctx={props} />;
          }
        })}
    </>
  );
}

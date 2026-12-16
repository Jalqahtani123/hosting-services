"use client";

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Archive, Cpu, HardDrive, MemoryStick, Minus, Plus, Sparkles, Users } from "lucide-react";
import { maxPlayersForRam } from "@/lib/packages";
import { EXTRA_FOR_ROW, builderBreakdown, type BuilderExtras, type ExtraKey, type LimitRow } from "@/lib/builder-limits";
import { clampRam, monthlyPriceMinor, nvmeFor, priceMath, ramStops, vcpuFor, type PlanConfig } from "@/lib/plan-config";
import { capacityGuidance } from "@/lib/capacity-guidance";
import { formatMoney } from "@/lib/money";
import { translate, type Lang } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";

/** Accessible RAM slider: glowing fill, clickable GB ticks, −/+ buttons and keyboard support. */
export function RamSlider({
  cfg,
  available,
  value,
  onChange,
  lang = "en",
  disabled,
}: {
  cfg: PlanConfig;
  available: number;
  value: number;
  onChange: (gb: number) => void;
  lang?: Lang;
  disabled?: boolean;
}) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const stops = ramStops(cfg, available);
  const lo = stops[0];
  const hi = stops[stops.length - 1];
  const ram = clampRam(value, cfg, available);
  const pct = hi === lo ? 100 : ((ram - lo) / (hi - lo)) * 100;
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const every = Math.max(1, Math.ceil(stops.length / 9));
  const labelled = stops.filter((s, i) => i % every === 0 || i === stops.length - 1);

  const set = (gb: number) => !disabled && onChange(clampRam(gb, cfg, available));
  const fromPointer = (e: PointerEvent) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    set(lo + f * (hi - lo));
  };
  const onKey = (e: KeyboardEvent) => {
    const step = cfg.ramStepGb;
    const map: Record<string, number> = { ArrowRight: ram + step, ArrowUp: ram + step, ArrowLeft: ram - step, ArrowDown: ram - step, PageUp: ram + step * 4, PageDown: ram - step * 4, Home: lo, End: hi };
    if (e.key in map) {
      e.preventDefault();
      set(map[e.key]);
    }
  };

  return (
    <div className={cn("space-y-4", disabled && "opacity-50")} dir="ltr">
      <div className="flex items-center gap-3">
        <button type="button" className="btn-ghost h-11 w-11 shrink-0 !p-0" onClick={() => set(ram - cfg.ramStepGb)} disabled={disabled || ram <= lo} aria-label={tr("cfg.minus")} data-testid="ram-minus">
          <Minus className="h-5 w-5" />
        </button>
        <div className="flex-1 px-2">
          <div
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label={tr("cfg.ram")}
            aria-valuemin={lo}
            aria-valuemax={hi}
            aria-valuenow={ram}
            aria-valuetext={`${ram} GB`}
            aria-disabled={disabled}
            data-testid="ram-slider"
            onKeyDown={onKey}
            onPointerDown={(e) => {
              if (disabled) return;
              dragging.current = true;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              fromPointer(e);
            }}
            onPointerMove={(e) => dragging.current && fromPointer(e)}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
            className="group relative flex h-9 cursor-pointer touch-none items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            <div ref={track} className="relative h-2.5 w-full rounded-full bg-white/10">
              <div className="absolute inset-y-0 start-0 rounded-full bg-gradient-to-r from-brand to-accent shadow-[0_0_18px_2px_var(--brand)]" style={{ width: `${pct}%` }} />
              <div className="absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand bg-zinc-950 shadow-[0_0_14px_var(--brand)] transition-transform group-focus-visible:scale-110" style={{ left: `${pct}%` }} />
            </div>
          </div>
          <div className="relative mt-1 h-6">
            {labelled.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => set(s)}
                disabled={disabled}
                tabIndex={-1}
                aria-label={`${s} GB`}
                data-testid={`ram-tick-${s}`}
                className={cn("absolute -translate-x-1/2 rounded px-1 text-xs tabular-nums transition", s === ram ? "font-bold text-brand" : "text-zinc-500 hover:text-zinc-200")}
                style={{ left: `${hi === lo ? 100 : ((s - lo) / (hi - lo)) * 100}%` }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="btn-ghost h-11 w-11 shrink-0 !p-0" onClick={() => set(ram + cfg.ramStepGb)} disabled={disabled || ram >= hi} aria-label={tr("cfg.plus")} data-testid="ram-plus">
          <Plus className="h-5 w-5" />
        </button>
      </div>
      <div className="text-center">
        <span className="text-5xl font-black tabular-nums text-white" data-testid="ram-value">{ram}</span>
        <span className="ms-2 text-xl font-bold text-zinc-400">GB</span>
      </div>
    </div>
  );
}

/** "1 database", "3 slots": drops the plural s when the number is exactly one. */
export function unitFor(qty: number, unit: string): string {
  return qty === 1 && unit.endsWith("s") && unit !== "GB" ? unit.slice(0, -1) : unit;
}

/** The admin's workload size shortcuts that fit the plan limits and the free pool right now. */
export function visibleWorkloadChips(cfg: PlanConfig, available: number) {
  return cfg.workloadChips.filter((c) => c.ramGb >= cfg.minRamGb && clampRam(c.ramGb, cfg, available) === c.ramGb);
}

export function WorkloadChips({ cfg, available, value, onChange, lang = "en" }: { cfg: PlanConfig; available: number; value: number; onChange: (gb: number) => void; lang?: Lang }) {
  const chips = visibleWorkloadChips(cfg, available);
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="workload-chips">
      <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{translate(lang, "cfg.quick")}</span>
      {chips.map((c) => (
        <button
          key={`${c.label}-${c.ramGb}`}
          type="button"
          onClick={() => onChange(c.ramGb)}
          className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold transition", value === c.ramGb ? "border-brand bg-brand/15 text-brand" : "border-white/10 text-zinc-300 hover:border-white/30")}
        >
          {lang === "ar" && c.labelAr ? c.labelAr : c.label}
        </button>
      ))}
    </div>
  );
}

/** The single "what is this RAM good for" line: recommended players plus the kind of server it suits. */
export function CapacityGuidanceLine({ ram, cfg, lang = "en", className }: { ram: number; cfg: Pick<PlanConfig, "maxPlayersPerGb">; lang?: Lang; className?: string }) {
  const g = capacityGuidance(ram, cfg);
  return (
    <div className={cn("flex min-w-0 items-start gap-2 rounded-xl bg-white/5 p-3 text-xs text-zinc-200", className)} data-testid="capacity-guidance" data-band={g.band} data-players={`${g.players[0]}-${g.players[1]}`}>
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
      <span className="min-w-0 break-words">{lang === "ar" ? g.textAr : g.text}</span>
    </div>
  );
}

export type SummaryLine = { label: string; amount: number; tone?: "discount" };

/** Live order summary: RAM, auto vCPU / NVMe, transparent price math and the workload badge. */
export function OrderSummaryCard({
  cfg,
  ram,
  currency,
  lang = "en",
  lines = [],
  total,
  children,
  override,
  available,
  extras,
  onExtrasChange,
  isAdmin = false,
  hideGuidance = false,
}: {
  /** The configurator shows the guidance line under its slider instead, so the summary hides its own (one line on screen) */
  hideGuidance?: boolean;
  /** RAM (GB) the node can still sell: enables the itemized limits card and cap badges */
  available?: number;
  /** Extra vCPU / disk / backups / databases / player slots the customer picked (custom builds only) */
  extras?: BuilderExtras;
  onExtrasChange?: (next: BuilderExtras) => void;
  /** Admins see the admin caps (public × multiplier); customers see the public caps */
  isAdmin?: boolean;
  /** Package selection: price, vCPU, NVMe and players come from the package instead of the slider formula */
  override?: { vcpu: number; nvmeGb: number; maxPlayers: number; monthlyMinor: number; label: string };
  cfg: PlanConfig;
  ram: number;
  currency: string;
  lang?: Lang;
  /** extra lines below the base price (subdomain, add-ons, promo) */
  lines?: SummaryLine[];
  total?: number;
  children?: ReactNode;
}) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const limits = !override && available !== undefined ? builderBreakdown(cfg, ram, available, { isAdmin, extras }) : null;
  const monthly = override ? override.monthlyMinor : limits ? limits.monthlyMinor : monthlyPriceMinor(ram, cfg);
  const rows = [
    { icon: MemoryStick, label: tr("cfg.ram"), value: `${ram} GB`, id: "ram" },
    { icon: Cpu, label: tr("cfg.vcpu"), value: `${override ? override.vcpu : vcpuFor(ram, cfg.vcpuTiers)} vCPU`, id: "vcpu" },
    { icon: Users, label: tr("cfg.players"), value: String(override ? override.maxPlayers : maxPlayersForRam(ram, cfg)), id: "players" },
    { icon: HardDrive, label: tr("cfg.nvme"), value: `${override ? override.nvmeGb : nvmeFor(ram, cfg)} GB`, id: "nvme" },
    { icon: Archive, label: tr("cfg.backups"), value: String(cfg.backupSlotsIncluded), id: "backups" },
  ];
  return (
    <div className="card card-pad space-y-4 border-brand/30 bg-gradient-to-br from-brand/10 to-accent/10" data-testid="order-summary">
      <h3 className="text-lg font-bold text-white">{tr("cfg.summary")}</h3>
      {/* In builder mode the limits card below already lists every one of these rows with quantities and prices. */}
      {!limits && (
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-zinc-300"><r.icon className="h-4 w-4 text-brand" />{r.label}</span>
            <b className="tabular-nums text-white" data-testid={`summary-${r.id}`} dir="ltr">{r.value}</b>
          </li>
        ))}
      </ul>
      )}
      <div className={cn(!limits && "border-t border-white/10 pt-3")}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-zinc-300">{tr("cfg.perMonth").replace("/", "").trim()}</span>
          <span className="text-3xl font-black tabular-nums text-white" data-testid="summary-price" dir="ltr">{formatMoney(monthly, currency)}</span>
        </div>
        <p className="mt-1 text-xs tabular-nums text-zinc-400" data-testid="summary-math" dir="ltr">{override ? override.label : `${priceMath(ram, cfg, currency)} ${tr("cfg.perMonth")}`}</p>
      </div>
      {limits && <LimitsCard rows={limits.rows} monthlyMinor={limits.monthlyMinor} cfg={cfg} currency={currency} onExtrasChange={onExtrasChange} extras={extras} />}
      {lines.length > 0 && (
        <ul className="space-y-1.5 border-t border-white/10 pt-3 text-sm">
          {lines.map((l, i) => (
            <li key={i} className={cn("flex justify-between gap-3", l.tone === "discount" && "text-emerald-400")}>
              <span className={l.tone === "discount" ? "" : "text-zinc-300"}>{l.label}</span>
              <span className="tabular-nums" dir="ltr">{l.tone === "discount" ? "−" : ""}{formatMoney(Math.abs(l.amount), currency)}</span>
            </li>
          ))}
        </ul>
      )}
      {total !== undefined && (
        <div className="flex items-end justify-between border-t border-white/10 pt-3">
          <span className="text-zinc-300">{tr("cfg.dueToday")}</span>
          <span className="text-2xl font-black tabular-nums text-white" data-testid="summary-total" dir="ltr">{formatMoney(total, currency)}</span>
        </div>
      )}
      {!hideGuidance && <CapacityGuidanceLine ram={ram} cfg={cfg} lang={lang} />}
      {children}
    </div>
  );
}

/** Itemized builder limits: quantity, selectable range, unit QAR price, line subtotal, cap badges and the monthly total. */
function LimitsCard({ rows, monthlyMinor, cfg, currency, extras, onExtrasChange }: { rows: LimitRow[]; monthlyMinor: number; cfg: PlanConfig; currency: string; extras?: BuilderExtras; onExtrasChange?: (next: BuilderExtras) => void }) {
  const setExtra = (row: LimitRow, raw: string) => {
    const key: ExtraKey | null = EXTRA_FOR_ROW[row.id];
    if (!key || !extras || !onExtrasChange) return;
    const n = raw.trim() === "" ? 0 : Number(raw);
    if (!Number.isInteger(n) || n < 0) return; // keep the last valid value
    onExtrasChange({ ...extras, [key]: Math.min(row.extraMax, n) });
  };
  return (
    <div className="border-t border-white/10 pt-3" data-testid="limits-card">
      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-400">Limits &amp; unit prices</h4>
      <ul className="space-y-2.5 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="min-w-0" data-testid={`limit-${r.id}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-zinc-200">{r.label}</span>
              <b className="tabular-nums text-white" dir="ltr" data-testid={`limit-qty-${r.id}`}>{r.qty} {unitFor(r.qty, r.unit)}</b>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-zinc-400">
              <span className="tabular-nums" dir="ltr">{r.min === r.max ? `fixed ${r.max}` : `${r.min} to ${r.max}`} {unitFor(r.max, r.unit)}</span>
              <span className="tabular-nums" dir="ltr">
                {r.included ? "Free / Included" : `${formatMoney(r.unitPrice, currency)} per ${r.unit === "cores" ? "core" : r.unit === "GB" ? "GB" : r.unit.replace(/s$/, "")} = ${formatMoney(r.subtotal, currency)}`}
              </span>
            </div>
            {r.extraMax > 0 && (
              <label className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                <span>Extra</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={r.extraMax}
                  step={1}
                  value={r.extraQty}
                  disabled={!onExtrasChange}
                  onChange={(e) => setExtra(r, e.target.value)}
                  className="input !py-1 w-20 tabular-nums"
                  aria-label={`Extra ${r.label}`}
                  data-testid={`extra-input-${r.id}`}
                  dir="ltr"
                />
                <span className="text-zinc-500">of up to {r.extraMax} {r.unit}</span>
              </label>
            )}
            {r.atCap && r.capReason && <span className="mt-1 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300" data-testid={`cap-${r.id}`}>{r.capReason}</span>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-white/10 pt-3 text-sm" data-testid="limits-total">
        <span className="text-zinc-300">Total per month</span>
        <b className="tabular-nums text-white" dir="ltr">{formatMoney(monthlyMinor, currency)}</b>
      </div>
      <p className="mt-2 text-xs text-zinc-500">RAM is billed at {formatMoney(Math.round(cfg.pricePerGbQar * 100), currency)} per GB / month. vCPU, disk, player slots and backups follow your RAM. Extras above are priced per unit, and Free / Included means no charge.</p>
    </div>
  );
}

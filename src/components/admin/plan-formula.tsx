"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { StickySaveBar } from "@/components/ui/sticky-save-bar";
import { Field, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { OrderSummaryCard, RamSlider } from "@/components/order/ram-picker";
import { savePlanConfig } from "@/actions/admin/plan-config";
import { PACKAGE_MODES, SOFTWARE_KEYS, clampRam, normalizeTiers, validatePlanConfig, type PackageMode, type PlanConfig, type SoftwareKey } from "@/lib/plan-config";
import { PageHeader } from "./kit";
import { translate } from "@/lib/i18n-dict";

const SW_LABEL: Record<SoftwareKey, string> = { PAPER: "Paper", PURPUR: "Purpur", VANILLA: "Vanilla", FABRIC: "Fabric", FORGE: "Forge", BEDROCK_GEYSER: "Bedrock / Geyser", BEDROCK: "Bedrock edition", VELOCITY: "Velocity proxy (requires backend servers)", BUNGEECORD: "BungeeCord proxy (requires backend servers)" };

const MODE_INFO: Record<PackageMode, { title: string; body: string }> = {
  SLIDER_ONLY: { title: "Slider only", body: "Customers build their own server with the RAM slider." },
  PACKAGES_ONLY: { title: "Packages only", body: "Customers pick one of your visible packages. No slider." },
  PACKAGES_AND_SLIDER: { title: "Packages + slider", body: "Packages first, then a Custom RAM slider underneath." },
};

function Num({ label, value, onChange, min = 0, suffix, testid, hint }: { label: string; value: number; onChange: (v: number) => void; min?: number; suffix?: string; testid?: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-2">
        <input className="input tabular-nums" type="number" min={min} value={Number.isFinite(value) ? value : ""} data-testid={testid} onChange={(e) => onChange(e.target.value === "" ? NaN : Math.round(Number(e.target.value)))} />
        {suffix && <span className="shrink-0 text-xs text-text-secondary">{suffix}</span>}
      </div>
    </Field>
  );
}

export function PlanFormula({ initial, currency, children }: { initial: PlanConfig; currency: string; children?: ReactNode }) {
  const { run, pending } = useAction();
  const [saved, setSaved] = useState(initial);
  const [cfg, setCfg] = useState(initial);
  const [previewRam, setPreviewRam] = useState(6);
  const [lang, setLang] = useState<"en" | "ar">("en");
  const set = <K extends keyof PlanConfig>(k: K, v: PlanConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));

  const dirty = useMemo(() => JSON.stringify(cfg) !== JSON.stringify(saved), [cfg, saved]);
  const allNumbers = [
    cfg.maxPlayersPerGb, cfg.pricePerGbQar, cfg.minRamGb, cfg.maxRamGb, cfg.ramStepGb, cfg.nvmeGbPerRamGb, cfg.backupSlotsIncluded, cfg.customSubdomainPriceQar,
    cfg.extraVcpuPriceQar, cfg.extraVcpuMax, cfg.extraDiskPriceQar, cfg.extraDiskMaxGb, cfg.extraPortPriceQar, cfg.extraPortsMax, cfg.extraBackupPriceQar, cfg.extraBackupsMax,
    cfg.databasesIncluded, cfg.databasePriceQar, cfg.databasesMax, cfg.extraPlayersPriceQar, cfg.extraPlayersMax, cfg.adminMaxRamGb, cfg.adminCapMultiplier,
    ...cfg.vcpuTiers.flatMap((t) => [t.maxRam, t.vcpu]), ...cfg.workloadChips.map((c) => c.ramGb),
  ].every((n) => Number.isFinite(n) && n >= 0);
  const problem = !allNumbers ? "Fill in every number" : validatePlanConfig(cfg);
  const draftForPreview: PlanConfig = useMemo(() => (allNumbers && !problem ? { ...cfg, vcpuTiers: normalizeTiers(cfg.vcpuTiers) } : saved), [cfg, saved, allNumbers, problem]);
  const ram = clampRam(previewRam, draftForPreview);

  async function save() {
    const next: PlanConfig = { ...cfg, vcpuTiers: normalizeTiers(cfg.vcpuTiers) };
    const r = await run(() => savePlanConfig(next));
    if (r.ok) {
      setSaved(next);
      setCfg(next);
    }
  }

  return (
    <section className="space-y-5" data-testid="plan-formula">
      <PageHeader title={<>Package &amp; Pricing Studio</>}>Choose what customers can order, manage fixed packages, and tune the RAM-slider formula. Changes apply to the storefront and checkout right after saving.</PageHeader>

      <div className="card card-pad space-y-3" data-testid="package-mode">
        <h3 className="text-sm font-semibold text-text-primary">What customers can order</h3>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3" role="radiogroup" aria-label="Package mode">
          {PACKAGE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={cfg.packageMode === m}
              data-testid={`mode-${m}`}
              onClick={() => set("packageMode", m)}
              className={`min-w-0 rounded-xl border p-3 text-start transition ${cfg.packageMode === m ? "border-accent-primary bg-accent-muted" : "border-border-subtle hover:bg-bg-elevated"}`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold text-text-primary">
                {MODE_INFO[m].title}
                <span aria-hidden="true" data-testid={`mode-indicator-${m}`} className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${cfg.packageMode === m ? "border-accent-primary bg-accent-primary text-accent-text" : "border-border-strong"}`}>
                  {cfg.packageMode === m && <Check className="h-3 w-3" />}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-text-secondary">{MODE_INFO[m].body}</div>
            </button>
          ))}
        </div>
      </div>

      {children}

      <div>
        <h3 className="text-base font-semibold text-text-primary">Custom RAM slider formula &amp; limits</h3>
        <p className="mt-1 text-sm text-text-secondary">Slider customers pick RAM only, price, vCPU, NVMe and player slots follow this formula.</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <div className="card card-pad grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num label={`Price per GB (${currency})`} value={cfg.pricePerGbQar} onChange={(v) => set("pricePerGbQar", v)} testid="price-per-gb" />
            <Num label="Min RAM" suffix="GB" min={1} value={cfg.minRamGb} onChange={(v) => set("minRamGb", v)} testid="min-ram" />
            <Num label="Max RAM" suffix="GB" min={1} value={cfg.maxRamGb} onChange={(v) => set("maxRamGb", v)} testid="max-ram" />
            <Num label="RAM step" suffix="GB" min={1} value={cfg.ramStepGb} onChange={(v) => set("ramStepGb", v)} testid="ram-step" />
            <Num label="Max players per GB" hint="Slider servers get RAM × this" min={1} value={cfg.maxPlayersPerGb} onChange={(v) => set("maxPlayersPerGb", v)} testid="max-players-per-gb" />
            <Num label="NVMe per GB of RAM" suffix="GB" min={1} value={cfg.nvmeGbPerRamGb} onChange={(v) => set("nvmeGbPerRamGb", v)} testid="nvme-per-gb" />
            <Num label="Backups included" value={cfg.backupSlotsIncluded} onChange={(v) => set("backupSlotsIncluded", v)} testid="backups-included" />
            <Num label={`Custom subdomain fee (${currency})`} hint="0 = free" value={cfg.customSubdomainPriceQar} onChange={(v) => set("customSubdomainPriceQar", v)} testid="subdomain-fee" />
            <div className="flex items-end pb-2"><Toggle checked={cfg.dedicatedPortIncluded} onChange={(v) => set("dedicatedPortIncluded", v)} label="Dedicated port included" /></div>
          </div>

          <div className="card card-pad space-y-4" data-testid="extras-formula">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Extra resources &amp; caps</h3>
              <p className="mt-1 text-xs text-text-secondary">Price 0 means included. Max 0 means customers can&apos;t add that resource. Prices are whole {currency} per unit per month.</p>
            </div>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
              <Num label={`Extra vCPU price (${currency} / core)`} value={cfg.extraVcpuPriceQar} onChange={(v) => set("extraVcpuPriceQar", v)} testid="extra-vcpu-price" />
              <Num label="Max extra vCPU cores" value={cfg.extraVcpuMax} onChange={(v) => set("extraVcpuMax", v)} testid="extra-vcpu-max" />
              <Num label={`Extra NVMe price (${currency} / GB)`} value={cfg.extraDiskPriceQar} onChange={(v) => set("extraDiskPriceQar", v)} testid="extra-disk-price" />
              <Num label="Max extra NVMe" suffix="GB" value={cfg.extraDiskMaxGb} onChange={(v) => set("extraDiskMaxGb", v)} testid="extra-disk-max" />
              <Num label={`Extra port price (${currency} / port)`} value={cfg.extraPortPriceQar} onChange={(v) => set("extraPortPriceQar", v)} testid="extra-port-price" />
              <Num label="Max extra ports" hint="Keep 0 until multi-port provisioning ships" value={cfg.extraPortsMax} onChange={(v) => set("extraPortsMax", v)} testid="extra-port-max" />
              <Num label={`Extra backup slot price (${currency})`} value={cfg.extraBackupPriceQar} onChange={(v) => set("extraBackupPriceQar", v)} testid="extra-backup-price" />
              <Num label="Max extra backup slots" value={cfg.extraBackupsMax} onChange={(v) => set("extraBackupsMax", v)} testid="extra-backup-max" />
              <Num label="Databases included" hint="Every custom build gets this many" value={cfg.databasesIncluded} onChange={(v) => set("databasesIncluded", v)} testid="databases-included" />
              <Num label={`Extra database price (${currency})`} value={cfg.databasePriceQar} onChange={(v) => set("databasePriceQar", v)} testid="database-price" />
              <Num label="Max extra databases" value={cfg.databasesMax} onChange={(v) => set("databasesMax", v)} testid="database-max" />
              <Num label={`Extra player slot price (${currency} / slot)`} value={cfg.extraPlayersPriceQar} onChange={(v) => set("extraPlayersPriceQar", v)} testid="extra-players-price" />
              <Num label="Max extra player slots" value={cfg.extraPlayersMax} onChange={(v) => set("extraPlayersMax", v)} testid="extra-players-max" />
            </div>
          </div>

          <div className="card card-pad space-y-4" data-testid="admin-limits">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Admin limits</h3>
              <p className="mt-1 text-xs text-text-secondary">Admins may go above the public caps up to these values. Customers are never affected.</p>
            </div>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
              <Num label="Admin max RAM" suffix="GB" hint="0 = same as Max RAM" value={cfg.adminMaxRamGb} onChange={(v) => set("adminMaxRamGb", v)} testid="admin-max-ram" />
              <Num label="Admin cap multiplier" hint="Applied to every public extra cap (1 = same)" min={1} value={cfg.adminCapMultiplier} onChange={(v) => set("adminCapMultiplier", v)} testid="admin-cap-multiplier" />
              <div className="flex items-end pb-2"><Toggle checked={cfg.adminOverrideNodeCapacity} onChange={(v) => set("adminOverrideNodeCapacity", v)} label="Admin quotes may exceed free node RAM (orders still need a node with room)" /></div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">vCPU tiers</h3>
              <button type="button" className="btn-ghost btn-sm" onClick={() => set("vcpuTiers", [...cfg.vcpuTiers, { maxRam: (cfg.vcpuTiers.at(-1)?.maxRam ?? 0) + 4, vcpu: (cfg.vcpuTiers.at(-1)?.vcpu ?? 1) + 1 }])}><Plus className="h-3.5 w-3.5" /> Add tier</button>
            </div>
            <p className="mb-3 text-xs text-text-secondary">The first tier whose “up to RAM” covers the selected RAM decides the vCPU count. Use a big last value (e.g. 999) as the catch-all.</p>
            <div className="space-y-2" data-testid="vcpu-tiers">
              {cfg.vcpuTiers.map((t, i) => (
                <div key={i} className="flex flex-nowrap items-center gap-1.5 sm:gap-2">
                  <span className="shrink-0 whitespace-nowrap text-sm text-text-secondary">Up to</span>
                  <input className="input min-w-0 max-w-24 flex-1 tabular-nums" type="number" min={1} value={Number.isFinite(t.maxRam) ? t.maxRam : ""} aria-label="Max RAM for tier" onChange={(e) => set("vcpuTiers", cfg.vcpuTiers.map((x, j) => (j === i ? { ...x, maxRam: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) } : x)))} />
                  <span className="shrink-0 whitespace-nowrap text-sm text-text-secondary">GB →</span>
                  <input className="input min-w-0 max-w-20 flex-1 tabular-nums" type="number" min={1} value={Number.isFinite(t.vcpu) ? t.vcpu : ""} aria-label="vCPU for tier" onChange={(e) => set("vcpuTiers", cfg.vcpuTiers.map((x, j) => (j === i ? { ...x, vcpu: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) } : x)))} />
                  <span className="shrink-0 whitespace-nowrap text-sm text-text-secondary">vCPU</span>
                  <button type="button" className="touch-target relative ms-auto shrink-0 rounded p-1.5 text-text-secondary hover:text-status-offline disabled:opacity-30" disabled={cfg.vcpuTiers.length <= 1} aria-label="Remove tier" onClick={() => set("vcpuTiers", cfg.vcpuTiers.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </div>

          <div className="card card-pad">
            <h3 className="mb-3 font-semibold text-text-primary">Allowed software</h3>
            <div className="flex flex-wrap gap-x-6 gap-y-3" data-testid="allowed-software">
              {SOFTWARE_KEYS.map((k) => (
                <Toggle
                  key={k}
                  checked={cfg.allowedSoftware.includes(k)}
                  label={SW_LABEL[k]}
                  onChange={(on) => set("allowedSoftware", on ? SOFTWARE_KEYS.filter((x) => x === k || cfg.allowedSoftware.includes(x)) : cfg.allowedSoftware.filter((x) => x !== k))}
                />
              ))}
            </div>
            <p className="mt-3 text-xs text-text-secondary" data-testid="proxy-software-note">
              Velocity and BungeeCord are proxies: they route players to backend servers and do not run a playable world. They are off by default and stay hidden from customers until you tick them here.
            </p>
          </div>

          <div className="card card-pad">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">Quick-start workload chips</h3>
              <button type="button" className="btn-ghost btn-sm" disabled={cfg.workloadChips.length >= 8} onClick={() => set("workloadChips", [...cfg.workloadChips, { label: "New chip", labelAr: "", ramGb: cfg.minRamGb }])}><Plus className="h-3.5 w-3.5" /> Add chip</button>
            </div>
            <div className="space-y-2" data-testid="workload-chips-editor">
              {cfg.workloadChips.map((c, i) => (
                <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_1fr_90px_auto]">
                  <input className="input" value={c.label} placeholder="Label (English)" aria-label="Chip label" onChange={(e) => set("workloadChips", cfg.workloadChips.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                  <input className="input order-last col-span-2 sm:order-none sm:col-span-1" dir="rtl" value={c.labelAr} placeholder="التسمية (عربي)" aria-label="Chip label Arabic" onChange={(e) => set("workloadChips", cfg.workloadChips.map((x, j) => (j === i ? { ...x, labelAr: e.target.value } : x)))} />
                  <div className="flex items-center gap-1"><input className="input w-20 tabular-nums" type="number" min={1} value={Number.isFinite(c.ramGb) ? c.ramGb : ""} aria-label="Chip RAM" onChange={(e) => set("workloadChips", cfg.workloadChips.map((x, j) => (j === i ? { ...x, ramGb: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) } : x)))} /><span className="text-xs text-text-secondary">GB</span></div>
                  <button type="button" className="touch-target relative rounded p-1.5 text-text-secondary hover:text-status-offline" aria-label="Remove chip" onClick={() => set("workloadChips", cfg.workloadChips.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              {cfg.workloadChips.length === 0 && <p className="text-sm text-text-secondary">No chips, the storefront will only show the slider.</p>}
            </div>
          </div>
        </div>

        <div className="space-y-3 xl:sticky xl:top-20 xl:self-start">
          <div className="flex items-center justify-between">
            <span className="label !mb-0">Storefront preview</span>
            <div className="inline-flex rounded-lg border border-border-subtle p-0.5 text-xs">
              {(["en", "ar"] as const).map((l) => (
                <button key={l} type="button" onClick={() => setLang(l)} className={`rounded-lg px-2.5 py-1 font-semibold ${lang === l ? "bg-bg-elevated text-text-primary" : "text-text-secondary"}`}>{l === "en" ? "EN" : "عربي"}</button>
              ))}
            </div>
          </div>
          <div className="card card-pad" dir={lang === "ar" ? "rtl" : "ltr"}>
            <RamSlider cfg={draftForPreview} available={draftForPreview.maxRamGb} value={ram} onChange={setPreviewRam} lang={lang} />
          </div>
          <div dir={lang === "ar" ? "rtl" : "ltr"}>
            <OrderSummaryCard cfg={draftForPreview} ram={ram} currency={currency} lang={lang} />
          </div>
          <p className="text-xs text-text-secondary">{translate(lang, "cfg.numericNote")}</p>
        </div>
      </div>

      {problem && dirty && <p className="text-center text-xs text-status-offline" data-testid="plan-formula-problem">{problem}</p>}
      <div data-testid="plan-formula-savebar">
        <StickySaveBar dirty={dirty} saving={pending} onSave={() => (problem ? undefined : void save())} onDiscard={() => setCfg(saved)} />
      </div>
    </section>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus, Save, Trash2, Undo2 } from "lucide-react";
import { Field, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { OrderSummaryCard, RamSlider } from "@/components/order/ram-picker";
import { savePlanConfig } from "@/actions/admin/plan-config";
import { SOFTWARE_KEYS, clampRam, normalizeTiers, validatePlanConfig, type PlanConfig, type SoftwareKey } from "@/lib/plan-config";
import { translate } from "@/lib/i18n-dict";

const SW_LABEL: Record<SoftwareKey, string> = { PAPER: "Paper", PURPUR: "Purpur", VANILLA: "Vanilla", FABRIC: "Fabric", FORGE: "Forge", BEDROCK_GEYSER: "Bedrock / Geyser" };

function Num({ label, value, onChange, min = 0, suffix, testid, hint }: { label: string; value: number; onChange: (v: number) => void; min?: number; suffix?: string; testid?: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-2">
        <input className="input tabular-nums" type="number" min={min} value={Number.isFinite(value) ? value : ""} data-testid={testid} onChange={(e) => onChange(e.target.value === "" ? NaN : Math.round(Number(e.target.value)))} />
        {suffix && <span className="shrink-0 text-xs text-zinc-500">{suffix}</span>}
      </div>
    </Field>
  );
}

export function PlanFormula({ initial, currency }: { initial: PlanConfig; currency: string }) {
  const { run, pending } = useAction();
  const [saved, setSaved] = useState(initial);
  const [cfg, setCfg] = useState(initial);
  const [previewRam, setPreviewRam] = useState(6);
  const [lang, setLang] = useState<"en" | "ar">("en");
  const set = <K extends keyof PlanConfig>(k: K, v: PlanConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));

  const dirty = useMemo(() => JSON.stringify(cfg) !== JSON.stringify(saved), [cfg, saved]);
  const allNumbers = [cfg.pricePerGbQar, cfg.minRamGb, cfg.maxRamGb, cfg.ramStepGb, cfg.nvmeGbPerRamGb, cfg.backupSlotsIncluded, cfg.customSubdomainPriceQar, ...cfg.vcpuTiers.flatMap((t) => [t.maxRam, t.vcpu]), ...cfg.workloadChips.map((c) => c.ramGb)].every((n) => Number.isFinite(n) && n >= 0);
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
      <div>
        <h2 className="text-xl font-black text-white">Custom plan formula &amp; limits</h2>
        <p className="mt-1 text-sm text-zinc-400">Customers pick RAM only — price, vCPU and NVMe follow this formula. Changes apply to the storefront and checkout immediately after saving.</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <div className="card card-pad grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num label={`Price per GB (${currency})`} value={cfg.pricePerGbQar} onChange={(v) => set("pricePerGbQar", v)} testid="price-per-gb" />
            <Num label="Min RAM" suffix="GB" min={1} value={cfg.minRamGb} onChange={(v) => set("minRamGb", v)} testid="min-ram" />
            <Num label="Max RAM" suffix="GB" min={1} value={cfg.maxRamGb} onChange={(v) => set("maxRamGb", v)} testid="max-ram" />
            <Num label="RAM step" suffix="GB" min={1} value={cfg.ramStepGb} onChange={(v) => set("ramStepGb", v)} testid="ram-step" />
            <Num label="NVMe per GB of RAM" suffix="GB" min={1} value={cfg.nvmeGbPerRamGb} onChange={(v) => set("nvmeGbPerRamGb", v)} testid="nvme-per-gb" />
            <Num label="Backups included" value={cfg.backupSlotsIncluded} onChange={(v) => set("backupSlotsIncluded", v)} testid="backups-included" />
            <Num label={`Custom subdomain fee (${currency})`} hint="0 = free" value={cfg.customSubdomainPriceQar} onChange={(v) => set("customSubdomainPriceQar", v)} testid="subdomain-fee" />
            <div className="flex items-end pb-2"><Toggle checked={cfg.dedicatedPortIncluded} onChange={(v) => set("dedicatedPortIncluded", v)} label="Dedicated port included" /></div>
          </div>

          <div className="card card-pad">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-bold text-white">vCPU tiers</h3>
              <button type="button" className="btn-ghost btn-sm" onClick={() => set("vcpuTiers", [...cfg.vcpuTiers, { maxRam: (cfg.vcpuTiers.at(-1)?.maxRam ?? 0) + 4, vcpu: (cfg.vcpuTiers.at(-1)?.vcpu ?? 1) + 1 }])}><Plus className="h-3.5 w-3.5" /> Add tier</button>
            </div>
            <p className="mb-3 text-xs text-zinc-500">The first tier whose “up to RAM” covers the selected RAM decides the vCPU count. Use a big last value (e.g. 999) as the catch-all.</p>
            <div className="space-y-2" data-testid="vcpu-tiers">
              {cfg.vcpuTiers.map((t, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-zinc-400">Up to</span>
                  <input className="input w-24 tabular-nums" type="number" min={1} value={Number.isFinite(t.maxRam) ? t.maxRam : ""} aria-label="Max RAM for tier" onChange={(e) => set("vcpuTiers", cfg.vcpuTiers.map((x, j) => (j === i ? { ...x, maxRam: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) } : x)))} />
                  <span className="text-sm text-zinc-400">GB →</span>
                  <input className="input w-20 tabular-nums" type="number" min={1} value={Number.isFinite(t.vcpu) ? t.vcpu : ""} aria-label="vCPU for tier" onChange={(e) => set("vcpuTiers", cfg.vcpuTiers.map((x, j) => (j === i ? { ...x, vcpu: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) } : x)))} />
                  <span className="text-sm text-zinc-400">vCPU</span>
                  <button type="button" className="rounded p-1.5 text-zinc-500 hover:text-red-400 disabled:opacity-30" disabled={cfg.vcpuTiers.length <= 1} aria-label="Remove tier" onClick={() => set("vcpuTiers", cfg.vcpuTiers.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </div>

          <div className="card card-pad">
            <h3 className="mb-3 font-bold text-white">Allowed software</h3>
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
          </div>

          <div className="card card-pad">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-bold text-white">Quick-start workload chips</h3>
              <button type="button" className="btn-ghost btn-sm" disabled={cfg.workloadChips.length >= 8} onClick={() => set("workloadChips", [...cfg.workloadChips, { label: "New chip", labelAr: "", ramGb: cfg.minRamGb }])}><Plus className="h-3.5 w-3.5" /> Add chip</button>
            </div>
            <div className="space-y-2" data-testid="workload-chips-editor">
              {cfg.workloadChips.map((c, i) => (
                <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_1fr_90px_auto]">
                  <input className="input" value={c.label} placeholder="Label (English)" aria-label="Chip label" onChange={(e) => set("workloadChips", cfg.workloadChips.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                  <input className="input order-last col-span-2 sm:order-none sm:col-span-1" dir="rtl" value={c.labelAr} placeholder="التسمية (عربي)" aria-label="Chip label Arabic" onChange={(e) => set("workloadChips", cfg.workloadChips.map((x, j) => (j === i ? { ...x, labelAr: e.target.value } : x)))} />
                  <div className="flex items-center gap-1"><input className="input w-20 tabular-nums" type="number" min={1} value={Number.isFinite(c.ramGb) ? c.ramGb : ""} aria-label="Chip RAM" onChange={(e) => set("workloadChips", cfg.workloadChips.map((x, j) => (j === i ? { ...x, ramGb: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) } : x)))} /><span className="text-xs text-zinc-500">GB</span></div>
                  <button type="button" className="rounded p-1.5 text-zinc-500 hover:text-red-400" aria-label="Remove chip" onClick={() => set("workloadChips", cfg.workloadChips.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              {cfg.workloadChips.length === 0 && <p className="text-sm text-zinc-500">No chips — the storefront will only show the slider.</p>}
            </div>
          </div>
        </div>

        <div className="space-y-3 xl:sticky xl:top-20 xl:self-start">
          <div className="flex items-center justify-between">
            <span className="label !mb-0">Storefront preview</span>
            <div className="inline-flex rounded-lg border border-white/10 p-0.5 text-xs">
              {(["en", "ar"] as const).map((l) => (
                <button key={l} type="button" onClick={() => setLang(l)} className={`rounded-md px-2.5 py-1 font-semibold ${lang === l ? "bg-brand text-zinc-950" : "text-zinc-300"}`}>{l === "en" ? "EN" : "عربي"}</button>
              ))}
            </div>
          </div>
          <div className="card card-pad" dir={lang === "ar" ? "rtl" : "ltr"}>
            <RamSlider cfg={draftForPreview} available={draftForPreview.maxRamGb} value={ram} onChange={setPreviewRam} lang={lang} />
          </div>
          <div dir={lang === "ar" ? "rtl" : "ltr"}>
            <OrderSummaryCard cfg={draftForPreview} ram={ram} currency={currency} lang={lang} />
          </div>
          <p className="text-xs text-zinc-500">{translate(lang, "cfg.numericNote")}</p>
        </div>
      </div>

      <div className="sticky bottom-3 z-20" data-testid="plan-formula-savebar">
        <div className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 shadow-xl backdrop-blur transition ${dirty ? "border-amber-400/40 bg-zinc-900/95" : "border-white/10 bg-zinc-900/70"}`}>
          <span className={`text-sm ${dirty ? "font-semibold text-amber-300" : "text-zinc-500"}`}>{dirty ? "You have unsaved changes" : "All changes saved"}</span>
          {problem && dirty && <span className="text-xs text-red-300">{problem}</span>}
          <div className="ms-auto flex gap-2">
            <button type="button" className="btn-ghost" disabled={!dirty || pending} onClick={() => setCfg(saved)}><Undo2 className="h-4 w-4" /> Discard</button>
            <button type="button" className="btn-primary" disabled={!dirty || pending || !!problem} onClick={save} data-testid="plan-formula-save">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save formula
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

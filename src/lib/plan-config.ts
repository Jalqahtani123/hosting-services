/** Pure logic for the "build your own server" plan (5 QAR / GB model). Shared by storefront preview, admin and checkout. */
import { z } from "zod";
import { formatMoney } from "./money";

export const SOFTWARE_KEYS = ["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE", "BEDROCK_GEYSER", "BEDROCK"] as const;
export type SoftwareKey = (typeof SOFTWARE_KEYS)[number];

export type VcpuTier = { maxRam: number; vcpu: number };
export type WorkloadChip = { label: string; labelAr: string; ramGb: number };

export const PACKAGE_MODES = ["PACKAGES_AND_SLIDER", "PACKAGES_ONLY", "SLIDER_ONLY"] as const;
export type PackageMode = (typeof PACKAGE_MODES)[number];
export const DEFAULT_PACKAGE_MODE: PackageMode = "SLIDER_ONLY";

export function parsePackageMode(v: unknown): PackageMode {
  return (PACKAGE_MODES as readonly string[]).includes(v as string) ? (v as PackageMode) : DEFAULT_PACKAGE_MODE;
}

export type PlanConfig = {
  /** Which ordering surfaces the storefront shows: packages, the RAM slider, or both */
  packageMode: PackageMode;
  /** max-players granted per GB of RAM on slider-built servers */
  maxPlayersPerGb: number;
  pricePerGbQar: number;
  minRamGb: number;
  maxRamGb: number;
  ramStepGb: number;
  nvmeGbPerRamGb: number;
  backupSlotsIncluded: number;
  customSubdomainPriceQar: number;
  dedicatedPortIncluded: boolean;
  vcpuTiers: VcpuTier[];
  allowedSoftware: SoftwareKey[];
  workloadChips: WorkloadChip[];
};

export const DEFAULT_VCPU_TIERS: VcpuTier[] = [
  { maxRam: 3, vcpu: 2 },
  { maxRam: 6, vcpu: 3 },
  { maxRam: 12, vcpu: 4 },
  { maxRam: 999, vcpu: 6 },
];

export const DEFAULT_WORKLOAD_CHIPS: WorkloadChip[] = [
  { label: "4 GB Friends SMP", labelAr: "4 جيجابايت سيرفر أصدقاء", ramGb: 4 },
  { label: "8 GB Paper PvP", labelAr: "8 جيجابايت PvP", ramGb: 8 },
  { label: "12 GB Modded", labelAr: "12 جيجابايت مودات", ramGb: 12 },
];

export const DEFAULT_PLAN_CONFIG: PlanConfig = {
  packageMode: DEFAULT_PACKAGE_MODE,
  maxPlayersPerGb: 10,
  pricePerGbQar: 5,
  minRamGb: 2,
  maxRamGb: 16,
  ramStepGb: 1,
  nvmeGbPerRamGb: 10,
  backupSlotsIncluded: 3,
  customSubdomainPriceQar: 0,
  dedicatedPortIncluded: true,
  vcpuTiers: DEFAULT_VCPU_TIERS,
  allowedSoftware: [...SOFTWARE_KEYS],
  workloadChips: DEFAULT_WORKLOAD_CHIPS,
};

const tierSchema = z.object({ maxRam: z.number().int().min(1).max(100000), vcpu: z.number().int().min(1).max(128) });
const chipSchema = z.object({ label: z.string().trim().min(1).max(40), labelAr: z.string().trim().max(60).default(""), ramGb: z.number().int().min(1).max(1024) });

/** Sorted ascending by maxRam; duplicates removed (last wins). */
export function normalizeTiers(tiers: VcpuTier[]): VcpuTier[] {
  const map = new Map<number, number>();
  for (const t of tiers) map.set(t.maxRam, t.vcpu);
  return [...map.entries()].map(([maxRam, vcpu]) => ({ maxRam, vcpu })).sort((a, b) => a.maxRam - b.maxRam);
}

export function parseTiers(json: unknown): VcpuTier[] {
  const r = z.array(tierSchema).min(1).safeParse(json);
  return r.success ? normalizeTiers(r.data) : DEFAULT_VCPU_TIERS;
}

export function parseSoftware(json: unknown): SoftwareKey[] {
  const r = z.array(z.enum(SOFTWARE_KEYS)).safeParse(json);
  if (!r.success) return [...SOFTWARE_KEYS];
  const set = new Set(r.data);
  const list = SOFTWARE_KEYS.filter((k) => set.has(k));
  return list.length ? list : [...SOFTWARE_KEYS];
}

export function parseChips(json: unknown): WorkloadChip[] {
  const r = z.array(chipSchema).safeParse(json);
  return r.success ? r.data : DEFAULT_WORKLOAD_CHIPS;
}

export type PlanConfigRow = {
  packageMode: string;
  maxPlayersPerGb: number;
  pricePerGbQar: number;
  minRamGb: number;
  maxRamGb: number;
  ramStepGb: number;
  nvmeGbPerRamGb: number;
  backupSlotsIncluded: number;
  customSubdomainPriceQar: number;
  dedicatedPortIncluded: boolean;
  vcpuTiersJson: unknown;
  allowedSoftwareJson: unknown;
  workloadChipsJson: unknown;
};

const int = (v: unknown, fallback: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

export function parsePlanConfig(row: Partial<PlanConfigRow> | null | undefined): PlanConfig {
  const d = DEFAULT_PLAN_CONFIG;
  if (!row) return { ...d, vcpuTiers: [...d.vcpuTiers], allowedSoftware: [...d.allowedSoftware], workloadChips: [...d.workloadChips] };
  const minRamGb = int(row.minRamGb, d.minRamGb, 1, 1024);
  const maxRamGb = Math.max(minRamGb, int(row.maxRamGb, d.maxRamGb, 1, 1024));
  return {
    packageMode: parsePackageMode(row.packageMode),
    maxPlayersPerGb: int(row.maxPlayersPerGb, d.maxPlayersPerGb, 1, 100),
    pricePerGbQar: int(row.pricePerGbQar, d.pricePerGbQar, 0, 100000),
    minRamGb,
    maxRamGb,
    ramStepGb: int(row.ramStepGb, d.ramStepGb, 1, 64),
    nvmeGbPerRamGb: int(row.nvmeGbPerRamGb, d.nvmeGbPerRamGb, 1, 1000),
    backupSlotsIncluded: int(row.backupSlotsIncluded, d.backupSlotsIncluded, 0, 100),
    customSubdomainPriceQar: int(row.customSubdomainPriceQar, d.customSubdomainPriceQar, 0, 100000),
    dedicatedPortIncluded: row.dedicatedPortIncluded ?? d.dedicatedPortIncluded,
    vcpuTiers: parseTiers(row.vcpuTiersJson),
    allowedSoftware: parseSoftware(row.allowedSoftwareJson),
    workloadChips: parseChips(row.workloadChipsJson),
  };
}

/** First tier whose maxRam covers the selected RAM (the last tier otherwise). */
export function vcpuFor(ramGb: number, tiers: VcpuTier[]): number {
  const sorted = normalizeTiers(tiers.length ? tiers : DEFAULT_VCPU_TIERS);
  return (sorted.find((t) => ramGb <= t.maxRam) ?? sorted[sorted.length - 1]).vcpu;
}

export function nvmeFor(ramGb: number, cfg: Pick<PlanConfig, "nvmeGbPerRamGb">): number {
  return ramGb * cfg.nvmeGbPerRamGb;
}

/** Monthly price in minor units (1 QAR = 100). */
export function monthlyPriceMinor(ramGb: number, cfg: Pick<PlanConfig, "pricePerGbQar">): number {
  return ramGb * cfg.pricePerGbQar * 100;
}

/**
 * Snaps RAM to the step grid (anchored at min) and limits it to [min, max] and to the free pool RAM.
 * Never returns less than min — callers must still reject orders when availableRamGb < min.
 */
export function clampRam(ram: number, cfg: Pick<PlanConfig, "minRamGb" | "maxRamGb" | "ramStepGb">, availableRamGb?: number): number {
  const { minRamGb: min, ramStepGb: step } = cfg;
  let hi = cfg.maxRamGb;
  if (availableRamGb !== undefined && Number.isFinite(availableRamGb)) hi = Math.min(hi, Math.max(0, Math.floor(availableRamGb)));
  const top = min + Math.floor(Math.max(0, hi - min) / step) * step; // highest on-grid value ≤ hi
  const r = Number.isFinite(ram) ? ram : min;
  const snapped = min + Math.round((r - min) / step) * step;
  return Math.max(min, Math.min(top, snapped));
}

/** All selectable RAM values (for ticks). */
export function ramStops(cfg: Pick<PlanConfig, "minRamGb" | "maxRamGb" | "ramStepGb">, availableRamGb?: number): number[] {
  const top = clampRam(cfg.maxRamGb, cfg, availableRamGb);
  const out: number[] = [];
  for (let v = cfg.minRamGb; v <= top; v += cfg.ramStepGb) out.push(v);
  return out.length ? out : [cfg.minRamGb];
}

export type Workload = { key: "small" | "medium" | "large"; en: string; ar: string };

export function workloadFor(ramGb: number): Workload {
  if (ramGb <= 4) return { key: "small", en: "Best for 2–8 friends & Vanilla/Paper SMP", ar: "مناسب لـ 2–8 أصدقاء وسيرفر Vanilla/Paper SMP" };
  if (ramGb <= 10) return { key: "medium", en: "Best for 15–35 players, BoxPvP & 30+ plugins", ar: "مناسب لـ 15–35 لاعباً وBoxPvP وأكثر من 30 إضافة" };
  return { key: "large", en: "Best for heavy modpacks & large worlds", ar: "مناسب للمودباكات الثقيلة والعوالم الكبيرة" };
}

/** Transparent price line, e.g. "6 GB × 5 QAR = 30 QAR / month". */
export function priceMath(ramGb: number, cfg: Pick<PlanConfig, "pricePerGbQar">, currency = "QAR"): string {
  return `${ramGb} GB × ${formatMoney(Math.round(cfg.pricePerGbQar * 100), currency)} = ${formatMoney(Math.round(ramGb * cfg.pricePerGbQar * 100), currency)}`;
}

/** Client-safe validation used by the admin form and the save action. Returns an error message or null. */
export function validatePlanConfig(cfg: PlanConfig): string | null {
  if (cfg.minRamGb > cfg.maxRamGb) return "Minimum RAM can't be above maximum RAM";
  if (cfg.ramStepGb > cfg.maxRamGb - cfg.minRamGb && cfg.maxRamGb !== cfg.minRamGb) return "RAM step is larger than the min–max range";
  if (!cfg.vcpuTiers.length) return "Add at least one vCPU tier";
  if (new Set(cfg.vcpuTiers.map((t) => t.maxRam)).size !== cfg.vcpuTiers.length) return "vCPU tiers must have distinct max RAM values";
  if (!cfg.allowedSoftware.length) return "Allow at least one software type";
  return null;
}

export type OrderSpec = { ramGb: number; cpuCores: number; storageGb: number; backupSlots: number; monthlyMinor: number };

/** Authoritative resource spec + base monthly price for a requested RAM (used by checkout; never trust client numbers). */
export function buildOrderSpec(requestedRamGb: number, cfg: PlanConfig): OrderSpec {
  const ramGb = clampRam(requestedRamGb, cfg);
  return { ramGb, cpuCores: vcpuFor(ramGb, cfg.vcpuTiers), storageGb: nvmeFor(ramGb, cfg), backupSlots: cfg.backupSlotsIncluded, monthlyMinor: monthlyPriceMinor(ramGb, cfg) };
}

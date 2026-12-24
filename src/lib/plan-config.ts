/** Pure logic for the "build your own server" plan (5 QAR / GB model). Shared by storefront preview, admin and checkout. */
import { z } from "zod";
import { formatMoney } from "./money";

export const SOFTWARE_KEYS = ["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE", "BEDROCK_GEYSER", "BEDROCK", "VELOCITY", "BUNGEECORD"] as const;
export type SoftwareKey = (typeof SOFTWARE_KEYS)[number];

/** Proxies route players to backend servers and run no world, so they are opt-in: never part of a default / fallback allow-list. */
export const PROXY_SOFTWARE_KEYS: readonly SoftwareKey[] = ["VELOCITY", "BUNGEECORD"];
export const DEFAULT_ALLOWED_SOFTWARE: SoftwareKey[] = SOFTWARE_KEYS.filter((k) => !PROXY_SOFTWARE_KEYS.includes(k));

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
  /** Extra resources: whole QAR per extra unit per month (0 = included) and the public cap a customer may add (0 = not offered). */
  extraVcpuPriceQar: number;
  extraVcpuMax: number;
  extraDiskPriceQar: number;
  extraDiskMaxGb: number;
  extraPortPriceQar: number;
  extraPortsMax: number;
  extraBackupPriceQar: number;
  extraBackupsMax: number;
  /** Databases every custom build gets; extra databases are priced at databasePriceQar up to databasesMax */
  databasesIncluded: number;
  databasePriceQar: number;
  databasesMax: number;
  extraPlayersPriceQar: number;
  extraPlayersMax: number;
  /** Admin-only RAM ceiling (0 = same as maxRamGb) */
  adminMaxRamGb: number;
  /** Admin-only multiplier applied to every public extra cap (1 = same as public) */
  adminCapMultiplier: number;
  /** Admin-only: quote RAM above the node pool's free RAM. Real orders still need a node with room. */
  adminOverrideNodeCapacity: boolean;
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
  allowedSoftware: [...DEFAULT_ALLOWED_SOFTWARE],
  workloadChips: DEFAULT_WORKLOAD_CHIPS,
  extraVcpuPriceQar: 0,
  extraVcpuMax: 0,
  extraDiskPriceQar: 0,
  extraDiskMaxGb: 0,
  extraPortPriceQar: 0,
  extraPortsMax: 0,
  extraBackupPriceQar: 0,
  extraBackupsMax: 0,
  databasesIncluded: 1,
  databasePriceQar: 0,
  databasesMax: 0,
  extraPlayersPriceQar: 0,
  extraPlayersMax: 0,
  adminMaxRamGb: 0,
  adminCapMultiplier: 1,
  adminOverrideNodeCapacity: false,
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
  if (!r.success) return [...DEFAULT_ALLOWED_SOFTWARE];
  const set = new Set(r.data);
  const list = SOFTWARE_KEYS.filter((k) => set.has(k));
  return list.length ? list : [...DEFAULT_ALLOWED_SOFTWARE];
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
  extraVcpuPriceQar: number;
  extraVcpuMax: number;
  extraDiskPriceQar: number;
  extraDiskMaxGb: number;
  extraPortPriceQar: number;
  extraPortsMax: number;
  extraBackupPriceQar: number;
  extraBackupsMax: number;
  databasesIncluded: number;
  databasePriceQar: number;
  databasesMax: number;
  extraPlayersPriceQar: number;
  extraPlayersMax: number;
  adminMaxRamGb: number;
  adminCapMultiplier: number;
  adminOverrideNodeCapacity: boolean;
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
    extraVcpuPriceQar: int(row.extraVcpuPriceQar, d.extraVcpuPriceQar, 0, 100000),
    extraVcpuMax: int(row.extraVcpuMax, d.extraVcpuMax, 0, 1000),
    extraDiskPriceQar: int(row.extraDiskPriceQar, d.extraDiskPriceQar, 0, 100000),
    extraDiskMaxGb: int(row.extraDiskMaxGb, d.extraDiskMaxGb, 0, 100000),
    extraPortPriceQar: int(row.extraPortPriceQar, d.extraPortPriceQar, 0, 100000),
    extraPortsMax: int(row.extraPortsMax, d.extraPortsMax, 0, 100),
    extraBackupPriceQar: int(row.extraBackupPriceQar, d.extraBackupPriceQar, 0, 100000),
    extraBackupsMax: int(row.extraBackupsMax, d.extraBackupsMax, 0, 100),
    databasesIncluded: int(row.databasesIncluded, d.databasesIncluded, 0, 100),
    databasePriceQar: int(row.databasePriceQar, d.databasePriceQar, 0, 100000),
    databasesMax: int(row.databasesMax, d.databasesMax, 0, 100),
    extraPlayersPriceQar: int(row.extraPlayersPriceQar, d.extraPlayersPriceQar, 0, 100000),
    extraPlayersMax: int(row.extraPlayersMax, d.extraPlayersMax, 0, 100000),
    adminMaxRamGb: int(row.adminMaxRamGb, d.adminMaxRamGb, 0, 1024),
    adminCapMultiplier: int(row.adminCapMultiplier, d.adminCapMultiplier, 1, 10),
    adminOverrideNodeCapacity: row.adminOverrideNodeCapacity ?? d.adminOverrideNodeCapacity,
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

/**
 * "What this RAM suits" line. With `cfg` the recommended player range is clamped to the slots this RAM grants
 * (ram x maxPlayersPerGb), so it never promises more players than the plan allows.
 */
export function workloadFor(ramGb: number, cfg?: Pick<PlanConfig, "maxPlayersPerGb">): Workload {
  const slots = cfg ? Math.max(1, Math.round(ramGb * cfg.maxPlayersPerGb)) : Infinity;
  const range = (lo: number, hi: number) => {
    const top = Math.min(hi, slots);
    return top > lo ? { en: `${lo}–${top}`, ar: `${lo}–${top}`, one: false } : { en: `up to ${top}`, ar: `حتى ${top}`, one: top === 1 };
  };
  if (ramGb <= 4) {
    const r = range(2, 8);
    return { key: "small", en: `Best for ${r.en} ${r.one ? "friend" : "friends"} & Vanilla/Paper SMP`, ar: `مناسب لـ ${r.ar} أصدقاء وسيرفر Vanilla/Paper SMP` };
  }
  if (ramGb <= 10) {
    const r = range(15, 35);
    return { key: "medium", en: `Best for ${r.en} ${r.one ? "player" : "players"}, BoxPvP & 30+ plugins`, ar: `مناسب لـ ${r.ar} لاعباً وBoxPvP وأكثر من 30 إضافة` };
  }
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
  const extras: [string, number][] = [
    ["Extra vCPU", cfg.extraVcpuPriceQar], ["Extra disk", cfg.extraDiskPriceQar], ["Extra port", cfg.extraPortPriceQar],
    ["Extra backup", cfg.extraBackupPriceQar], ["Database", cfg.databasePriceQar], ["Extra player", cfg.extraPlayersPriceQar],
  ];
  for (const [label, n] of extras) if (!Number.isInteger(n) || n < 0) return `${label} price must be a whole number of QAR, 0 or more`;
  for (const n of [cfg.extraVcpuMax, cfg.extraDiskMaxGb, cfg.extraPortsMax, cfg.extraBackupsMax, cfg.databasesMax, cfg.extraPlayersMax, cfg.databasesIncluded]) {
    if (!Number.isInteger(n) || n < 0) return "Extra caps must be whole numbers, 0 or more";
  }
  if (cfg.extraPortsMax > 0) return "Extra ports can't be sold yet: each server gets one dedicated port. Set Max extra ports to 0";
  if (cfg.adminMaxRamGb !== 0 && cfg.adminMaxRamGb < cfg.maxRamGb) return "Admin max RAM must be 0 (same as the public maximum) or above it";
  if (!Number.isInteger(cfg.adminCapMultiplier) || cfg.adminCapMultiplier < 1 || cfg.adminCapMultiplier > 10) return "Admin cap multiplier must be a whole number from 1 to 10";
  return null;
}

export type OrderSpec = { ramGb: number; cpuCores: number; storageGb: number; backupSlots: number; monthlyMinor: number };

/** Authoritative resource spec + base monthly price for a requested RAM (used by checkout; never trust client numbers). */
export function buildOrderSpec(requestedRamGb: number, cfg: PlanConfig): OrderSpec {
  const ramGb = clampRam(requestedRamGb, cfg);
  return { ramGb, cpuCores: vcpuFor(ramGb, cfg.vcpuTiers), storageGb: nvmeFor(ramGb, cfg), backupSlots: cfg.backupSlotsIncluded, monthlyMinor: monthlyPriceMinor(ramGb, cfg) };
}

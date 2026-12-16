/** Pure logic for admin-managed packages (Package & Pricing Studio). Shared by admin UI, storefront and checkout. */
import { z } from "zod";
import { buildOrderSpec, type PackageMode, type PlanConfig } from "./plan-config";

export const PACKAGE_LIMITS = { vcpu: { min: 1, max: 32 }, players: { min: 1, max: 1000 }, storageGb: { min: 1, max: 10000 }, priceQarMax: 100000 } as const;

/** Customer-safe view of a package (serializable). Money in minor units. */
export type StorePackage = {
  id: string;
  name: string;
  nameAr: string;
  description: string;
  priceMinor: number;
  ramGb: number;
  vcpu: number;
  maxPlayers: number;
  storageGb: number;
  sortOrder: number;
  visible: boolean;
};

export type PackageRowLike = {
  id: string;
  name: string;
  nameAr: string | null;
  description: string | null;
  price: number;
  ramGb: number;
  cpuCores: number;
  maxPlayers: number;
  storageGb: number;
  sortOrder: number;
  active: boolean;
};

export function toStorePackage(r: PackageRowLike): StorePackage {
  return {
    id: r.id,
    name: r.name,
    nameAr: r.nameAr ?? "",
    description: r.description ?? "",
    priceMinor: r.price,
    ramGb: r.ramGb,
    vcpu: r.cpuCores,
    maxPlayers: r.maxPlayers,
    storageGb: r.storageGb,
    sortOrder: r.sortOrder,
    visible: r.active,
  };
}

/** QAR (decimals allowed) → integer minor units. */
export function qarToMinor(qar: number): number {
  return Math.round(qar * 100 + 1e-9);
}

/** Integer minor units → QAR number with at most 2 decimals. */
export function minorToQar(minor: number): number {
  return Math.round(minor) / 100;
}

/** Zod schema for the package form. `maxRamGb` is the admin's slider cap (a package can't exceed it). */
export function packageInputSchema(maxRamGb: number) {
  return z.object({
    name: z.string().trim().min(1, "Name (EN) is required").max(60, "Name (EN) is too long"),
    nameAr: z.string().trim().max(80, "Name (AR) is too long").default(""),
    description: z.string().trim().max(240, "Description is too long").default(""),
    priceQar: z
      .number({ message: "Price must be a number" })
      .finite()
      .min(0, "Price can't be negative")
      .max(PACKAGE_LIMITS.priceQarMax, "Price is too high")
      .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Price can have at most 2 decimals"),
    ramGb: z.number({ message: "RAM must be a number" }).int("RAM must be a whole number of GB").min(1, "RAM must be at least 1 GB").max(maxRamGb, `RAM can't exceed the ${maxRamGb} GB maximum set in the slider formula`),
    vcpu: z.number({ message: "vCPU must be a number" }).int("vCPU must be a whole number").min(PACKAGE_LIMITS.vcpu.min, "vCPU must be at least 1").max(PACKAGE_LIMITS.vcpu.max, `vCPU can't exceed ${PACKAGE_LIMITS.vcpu.max}`),
    maxPlayers: z.number({ message: "Max players must be a number" }).int("Max players must be a whole number").min(PACKAGE_LIMITS.players.min, "Max players must be at least 1").max(PACKAGE_LIMITS.players.max, `Max players can't exceed ${PACKAGE_LIMITS.players.max}`),
    storageGb: z.number({ message: "Storage must be a number" }).int("Storage must be a whole number of GB").min(PACKAGE_LIMITS.storageGb.min, "Storage must be at least 1 GB").max(PACKAGE_LIMITS.storageGb.max, `Storage can't exceed ${PACKAGE_LIMITS.storageGb.max} GB`),
  });
}
export type PackageInput = z.input<ReturnType<typeof packageInputSchema>>;

/** First problem message, or null when the input is valid. */
export function validatePackageInput(input: unknown, maxRamGb: number): string | null {
  const r = packageInputSchema(maxRamGb).safeParse(input);
  return r.success ? null : r.error.issues[0].message;
}

/** max-players for a slider-built server: RAM × rule, kept within the global player limits. */
export function maxPlayersForRam(ramGb: number, cfg: Pick<PlanConfig, "maxPlayersPerGb">): number {
  return Math.min(PACKAGE_LIMITS.players.max, Math.max(PACKAGE_LIMITS.players.min, Math.round(ramGb * cfg.maxPlayersPerGb)));
}

export type ResolvedSpec = {
  source: "package" | "slider";
  packageId: string | null;
  ramGb: number;
  cpuCores: number;
  maxPlayers: number;
  storageGb: number;
  backupSlots: number;
  monthlyMinor: number;
};

/** Authoritative spec + price for a package (price, RAM, vCPU, players and storage all come from the package row). */
export function packageSpec(pkg: Pick<StorePackage, "id" | "priceMinor" | "ramGb" | "vcpu" | "maxPlayers" | "storageGb">, cfg: Pick<PlanConfig, "backupSlotsIncluded">): ResolvedSpec {
  return { source: "package", packageId: pkg.id, ramGb: pkg.ramGb, cpuCores: pkg.vcpu, maxPlayers: pkg.maxPlayers, storageGb: pkg.storageGb, backupSlots: cfg.backupSlotsIncluded, monthlyMinor: pkg.priceMinor };
}

/** Authoritative spec + price for the slider (vCPU/NVMe/maxPlayers all derived from the formula). */
export function sliderSpec(requestedRamGb: number, cfg: PlanConfig): ResolvedSpec {
  const b = buildOrderSpec(requestedRamGb, cfg);
  return { source: "slider", packageId: null, ramGb: b.ramGb, cpuCores: b.cpuCores, maxPlayers: maxPlayersForRam(b.ramGb, cfg), storageGb: b.storageGb, backupSlots: b.backupSlots, monthlyMinor: b.monthlyMinor };
}

export const packagesEnabled = (mode: PackageMode) => mode !== "SLIDER_ONLY";
export const sliderEnabled = (mode: PackageMode) => mode !== "PACKAGES_ONLY";

/**
 * Resolves what the customer is buying from the DB-loaded packages and config (never from client prices).
 * `packageId` set → a visible package (only when the mode allows packages); otherwise the slider (only when the mode allows it).
 */
export function resolveOrderSpec(
  req: { packageId?: string | null; ramGb: number },
  packages: StorePackage[],
  cfg: PlanConfig,
): { ok: true; spec: ResolvedSpec } | { ok: false; error: string } {
  if (req.packageId) {
    if (!packagesEnabled(cfg.packageMode)) return { ok: false, error: "Packages aren't available right now" };
    const pkg = packages.find((p) => p.id === req.packageId && p.visible);
    if (!pkg) return { ok: false, error: "That package is no longer available" };
    return { ok: true, spec: packageSpec(pkg, cfg) };
  }
  if (!sliderEnabled(cfg.packageMode)) return { ok: false, error: "Choose one of the available packages" };
  if (!Number.isFinite(req.ramGb)) return { ok: false, error: "Choose an amount of RAM" };
  return { ok: true, spec: sliderSpec(req.ramGb, cfg) };
}

/**
 * Spec after a RAM-based upgrade/downgrade. Slider servers follow the formula. Package servers keep their package's
 * vCPU / players when growing (never less than before) and shrink toward the formula when downgrading (never more).
 */
export function upgradedSpec(
  current: { ramGb: number; cpuCores: number; maxPlayers: number | null; fromPackage: boolean },
  newRamGb: number,
  cfg: PlanConfig,
  ruleVcpu: number,
): { cpuCores: number; maxPlayers: number } {
  const rulePlayers = maxPlayersForRam(newRamGb, cfg);
  if (!current.fromPackage) return { cpuCores: ruleVcpu, maxPlayers: rulePlayers };
  const curPlayers = current.maxPlayers ?? maxPlayersForRam(current.ramGb, cfg);
  if (newRamGb >= current.ramGb) return { cpuCores: Math.max(current.cpuCores, ruleVcpu), maxPlayers: Math.max(curPlayers, rulePlayers) };
  return { cpuCores: Math.min(current.cpuCores, ruleVcpu), maxPlayers: Math.min(curPlayers, rulePlayers) };
}

/** A package can't be bought while the pool has less free RAM than it needs. */
/** The same plan listed twice (same name, RAM, price and specs) shows once; the first by sort order wins. Plans that differ in vCPU, players or disk stay separate. */
export function dedupePackages<T extends Pick<StorePackage, "name" | "ramGb" | "priceMinor"> & Partial<Pick<StorePackage, "vcpu" | "maxPlayers" | "storageGb">>>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((p) => {
    const key = `${p.name.trim().toLowerCase()}|${p.ramGb}|${p.priceMinor}|${p.vcpu ?? ""}|${p.maxPlayers ?? ""}|${p.storageGb ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function packageSoldOut(pkg: Pick<StorePackage, "ramGb">, remainingRamGb: number): boolean {
  return pkg.ramGb > remainingRamGb;
}

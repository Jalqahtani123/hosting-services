/** Pure logic for "Deploy Server for Customer" (admin only): validation, pricing and billing decisions. No database, safe for client components. */
import { z } from "zod";
import { monthlyPriceMinor, nvmeFor, vcpuFor, SOFTWARE_KEYS, PROXY_SOFTWARE_KEYS, type PlanConfig, type SoftwareKey } from "./plan-config";
import { maxPlayersForRam, packageSpec, type StorePackage } from "./packages";
import { SOFTWARE_CARDS, versionsForKey } from "./plan-software";

export const BILLING_MODES = ["CHARGE_WALLET", "COMP", "PENDING_INVOICE"] as const;
export type BillingMode = (typeof BILLING_MODES)[number];
export const BILLING_MODE_LABEL: Record<BillingMode, string> = { CHARGE_WALLET: "Charge wallet", COMP: "Comp (free)", PENDING_INVOICE: "Pending invoice" };
export const BILLING_MODE_HINT: Record<BillingMode, string> = {
  CHARGE_WALLET: "Debits the customer's wallet now. Nothing is created if the balance is too low.",
  COMP: "Free for the customer, never billed or renewed. Logged in the audit trail.",
  PENDING_INVOICE: "Created now but marked unpaid: the customer must renew from their wallet before the grace period ends or the server is deleted.",
};
export const PROXY_WARNING = "Requires backend servers";

export const DEPLOY_LIMITS = { vcpu: { min: 1, max: 32 }, diskGb: { min: 1, max: 4000 } } as const;

export const deploySchema = z.object({
  ownerId: z.string().min(1, "Choose a customer"),
  name: z.string().trim().min(3, "Server name must be at least 3 characters").max(40, "Server name must be at most 40 characters"),
  /** Package id, or null/absent for a custom build */
  planId: z.string().min(1).nullish(),
  /** Custom build resources (ignored when planId is set) */
  ramGb: z.number().int("RAM must be a whole number").optional(),
  vcpu: z.number().int("vCPU must be a whole number").optional(),
  diskGb: z.number().int("Disk must be a whole number").optional(),
  software: z.enum(SOFTWARE_KEYS),
  version: z.string().trim().min(1, "Choose a version"),
  billingMode: z.enum(BILLING_MODES),
  subdomain: z.string().trim().toLowerCase().max(40).optional(),
  /** Internal admin note, audit log only */
  note: z.string().trim().max(200).optional(),
});
export type DeployInput = z.input<typeof deploySchema>;
export type DeployData = z.output<typeof deploySchema>;

/** Only the single ADMIN may deploy for customers; staff are always refused (403). */
export function deployForbidden(role: string | null | undefined): { error: string; status: 403 } | null {
  return role === "ADMIN" ? null : { error: "Forbidden: only the admin can deploy servers for customers", status: 403 };
}

export type DeploySpec = { packageId: string | null; ramGb: number; cpuCores: number; storageGb: number; maxPlayers: number; backupSlots: number; monthlyMinor: number };

/** Admin RAM ceiling for custom builds (adminMaxRamGb 0 = same as the public maximum). */
export function adminRamMax(cfg: Pick<PlanConfig, "maxRamGb" | "adminMaxRamGb">): number {
  return Math.max(cfg.maxRamGb, cfg.adminMaxRamGb || 0);
}

/** Software gate: the global allowed list applies to admin deploys too (proxies are opt-in), and the version must be a real option. */
export function softwareProblem(key: SoftwareKey, version: string, cfg: Pick<PlanConfig, "allowedSoftware">): string | null {
  if (!cfg.allowedSoftware.includes(key)) {
    return PROXY_SOFTWARE_KEYS.includes(key) ? "Proxies are disabled in the plan settings. Enable them there first." : "That software isn't enabled in the plan settings";
  }
  if (!versionsForKey(key).includes(version)) return "Unsupported version for this software";
  return null;
}

/** Authoritative spec and monthly price. A package row always wins; custom prices come from the plan formula (+ configured extras), never from the client. */
export function resolveDeploySpec(input: Pick<DeployData, "planId" | "ramGb" | "vcpu" | "diskGb">, packages: StorePackage[], cfg: PlanConfig): { ok: true; spec: DeploySpec } | { ok: false; error: string } {
  if (input.planId) {
    const pkg = packages.find((p) => p.id === input.planId);
    if (!pkg) return { ok: false, error: "That package no longer exists" };
    return { ok: true, spec: packageSpec(pkg, cfg) };
  }
  const { ramGb, vcpu, diskGb } = input;
  if (ramGb === undefined || vcpu === undefined || diskGb === undefined) return { ok: false, error: "Choose a plan, or enter RAM, vCPU and disk" };
  const ramMax = adminRamMax(cfg);
  if (ramGb < cfg.minRamGb || ramGb > ramMax) return { ok: false, error: `RAM must be between ${cfg.minRamGb} and ${ramMax} GB` };
  if (vcpu < DEPLOY_LIMITS.vcpu.min || vcpu > DEPLOY_LIMITS.vcpu.max) return { ok: false, error: `vCPU must be between ${DEPLOY_LIMITS.vcpu.min} and ${DEPLOY_LIMITS.vcpu.max}` };
  if (diskGb < DEPLOY_LIMITS.diskGb.min || diskGb > DEPLOY_LIMITS.diskGb.max) return { ok: false, error: `Disk must be between ${DEPLOY_LIMITS.diskGb.min} and ${DEPLOY_LIMITS.diskGb.max} GB` };
  const extraVcpu = Math.max(0, vcpu - vcpuFor(ramGb, cfg.vcpuTiers));
  const extraDisk = Math.max(0, diskGb - nvmeFor(ramGb, cfg));
  const monthlyMinor = monthlyPriceMinor(ramGb, cfg) + Math.round((extraVcpu * cfg.extraVcpuPriceQar + extraDisk * cfg.extraDiskPriceQar) * 100);
  return { ok: true, spec: { packageId: null, ramGb, cpuCores: vcpu, storageGb: diskGb, maxPlayers: maxPlayersForRam(ramGb, cfg), backupSlots: cfg.backupSlotsIncluded, monthlyMinor } };
}

export type BillingTerms = {
  /** Minor units debited from the customer's wallet now (0 = nothing) */
  chargeMinor: number;
  /** Renewal price stored on the server */
  monthlyPrice: number;
  expiresAt: Date | null;
  billingState: "ACTIVE" | "GRACE_PERIOD";
  graceEndsAt: Date | null;
  autoRenew: boolean;
};

const DAY = 86_400_000;

/**
 * What each billing mode writes. COMP = price 0, no expiry, never renewed (the lifecycle only renews servers with a price).
 * PENDING_INVOICE = the existing unpaid state: GRACE_PERIOD with a deadline and an already-due expiry, cleared by the customer's wallet renewal.
 */
export function billingTerms(mode: BillingMode, priceMinor: number, opts: { now: Date; periodDays: number; graceDays: number }): BillingTerms {
  const price = Math.max(0, Math.trunc(priceMinor));
  const periodEnd = new Date(opts.now.getTime() + opts.periodDays * DAY);
  if (mode === "COMP") return { chargeMinor: 0, monthlyPrice: 0, expiresAt: null, billingState: "ACTIVE", graceEndsAt: null, autoRenew: false };
  if (mode === "PENDING_INVOICE") {
    return { chargeMinor: 0, monthlyPrice: price, expiresAt: opts.now, billingState: "GRACE_PERIOD", graceEndsAt: new Date(opts.now.getTime() + Math.max(1, opts.graceDays) * DAY), autoRenew: true };
  }
  return { chargeMinor: price, monthlyPrice: price, expiresAt: periodEnd, billingState: "ACTIVE", graceEndsAt: null, autoRenew: true };
}

/** Wallet check used for the clear "insufficient funds" message (the real guard is adjustWallet's conditional update). */
export function fundsShortfall(balanceMinor: number, chargeMinor: number): number {
  return Math.max(0, chargeMinor - Math.max(0, balanceMinor));
}

/** Search text for the customer picker: trimmed, capped, null when too short to search. */
export function normalizeCustomerQuery(raw: unknown): string | null {
  const q = String(raw ?? "").trim().slice(0, 80);
  return q.length >= 2 ? q : null;
}

export const CUSTOMER_SEARCH_LIMIT = 8;
export type CustomerHit = { id: string; name: string | null; email: string; walletMinor: number };

/** Whitelist mapper: whatever else a user row carries (password hash, 2FA secret, tokens, IPs) can never reach the client. */
export function toCustomerHit(row: { id: string; name: string | null; email: string; walletBalance: number }): CustomerHit {
  return { id: row.id, name: row.name, email: row.email, walletMinor: row.walletBalance };
}

export const SOFTWARE_OPTIONS = SOFTWARE_KEYS.map((key) => ({ key, bedrockEnabled: SOFTWARE_CARDS[key].bedrockEnabled, proxy: PROXY_SOFTWARE_KEYS.includes(key) }));

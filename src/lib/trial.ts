/** Pure helpers for admin custom / free-trial servers (unit-tested, safe to import from client components). */
import { z } from "zod";
import type { Software } from "@prisma/client";
import { versionsFor } from "./minecraft";

/** suspendedReason written when a trial runs out; only a suspension with this reason is lifted by "Keep Server & Renew". */
export const TRIAL_EXPIRED_REASON = "Free trial ended. Keep your server and renew to bring it back, your world and address are saved.";
/** Days added to an already-expired trial when an admin unsuspends it, so the next lifecycle tick does not suspend it again. */
export const TRIAL_UNSUSPEND_EXTENSION_DAYS = 7;
export const TRIAL_RENEW_MESSAGE = "Free trial servers can't be renewed for 30 days, use Keep Server & Renew instead.";

export const TRIAL_DURATIONS = [3, 7, 14, 30] as const;
export type TrialDuration = (typeof TRIAL_DURATIONS)[number];

/** Presets offered in the creator. GEYSER = Paper + Geyser/Floodgate for Bedrock crossplay. */
export const TRIAL_SOFTWARE = ["PAPER", "PURPUR", "FABRIC", "FORGE", "NEOFORGE", "VANILLA", "GEYSER"] as const;
export type TrialSoftware = (typeof TRIAL_SOFTWARE)[number];

export const TRIAL_SOFTWARE_LABEL: Record<TrialSoftware, string> = {
  PAPER: "Paper", PURPUR: "Purpur", FABRIC: "Fabric", FORGE: "Forge", NEOFORGE: "NeoForge", VANILLA: "Vanilla", GEYSER: "Paper + Geyser (Bedrock crossplay)",
};

export function trialSoftwareSpec(key: TrialSoftware): { software: Software; bedrockEnabled: boolean } {
  return key === "GEYSER" ? { software: "PAPER", bedrockEnabled: true } : { software: key, bedrockEnabled: false };
}

export function trialVersions(key: TrialSoftware): string[] {
  const { software, bedrockEnabled } = trialSoftwareSpec(key);
  return versionsFor(software).filter((v) => !bedrockEnabled || v !== "1.8.8");
}

export const trialServerSchema = z.object({
  ownerId: z.string().min(1, "Choose a user"),
  name: z.string().trim().min(3, "Server name must be at least 3 characters").max(40),
  ramGb: z.number().int("RAM must be a whole number").min(1, "RAM must be at least 1 GB").max(256),
  vcpu: z.number().int("vCPU must be a whole number").min(1, "vCPU must be at least 1").max(64),
  diskGb: z.number().int("Disk must be a whole number").min(1, "Disk must be at least 1 GB").max(4000),
  backupSlots: z.number().int().min(0).max(50),
  maxPlayers: z.number().int("Player cap must be a whole number").min(1).max(10_000),
  software: z.enum(TRIAL_SOFTWARE),
  version: z.string().trim().min(1, "Choose a version"),
  /** true = complimentary grant: 0 QAR, never wallet-billed during the trial */
  freeTrial: z.boolean(),
  /** Internal admin note; never shown to customers */
  label: z.string().trim().max(80).optional(),
  /** null = No Expiry */
  durationDays: z.union([z.literal(3), z.literal(7), z.literal(14), z.literal(30)]).nullable(),
  /** Price (minor units) charged on "Keep Server & Renew"; empty = derived from the plan formula */
  renewalMinor: z.number().int().min(0).max(100_000_000).optional(),
});
export type TrialServerInput = z.input<typeof trialServerSchema>;

export function trialEndsAtFor(now: Date, durationDays: TrialDuration | null): Date | null {
  return durationDays === null ? null : new Date(now.getTime() + durationDays * 86_400_000);
}

/** Whole days left (rounded up, never negative); null for a trial without an end date. */
export function trialDaysLeft(trialEndsAt: Date | string | null, now: number = Date.now()): number | null {
  if (!trialEndsAt) return null;
  const ms = new Date(trialEndsAt).getTime() - now;
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

/** What the badge says, language-free: no end date, ended, or N days left. */
export type TrialBadgeParts = { kind: "open" } | { kind: "ended" } | { kind: "days"; n: number };
export function trialBadgeParts(trialEndsAt: Date | string | null, now: number = Date.now()): TrialBadgeParts {
  const d = trialDaysLeft(trialEndsAt, now);
  if (d === null) return { kind: "open" };
  return d === 0 ? { kind: "ended" } : { kind: "days", n: d };
}

/** Compact English badge text, e.g. "Free Trial: 5 days left". */
export function trialBadgeText(trialEndsAt: Date | string | null, now: number = Date.now()): string {
  const p = trialBadgeParts(trialEndsAt, now);
  if (p.kind === "open") return "Free Trial";
  if (p.kind === "ended") return "Free Trial ended";
  return `Free Trial: ${p.n} ${p.n === 1 ? "day" : "days"} left`;
}

/** Only these trial fields ever reach a customer-facing DTO; the internal admin label is deliberately absent. */
export function customerTrialFields(s: { isTrial: boolean; trialEndsAt: Date | null }): { isTrial: boolean; trialEndsAt: string | null } {
  return { isTrial: s.isTrial, trialEndsAt: s.isTrial ? s.trialEndsAt?.toISOString() ?? null : null };
}

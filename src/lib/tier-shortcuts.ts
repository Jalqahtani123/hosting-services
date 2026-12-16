/** Quick "tier" starting points for the configurator (pure, unit-tested). RAM values come from the plan config, never hard-coded sizes. */
import { clampRam, type PlanConfig } from "./plan-config";
import { maxPlayersForRam } from "./packages";

export type TierKey = "beginner" | "survival" | "pvp" | "network";

export type TierShortcut = {
  key: TierKey;
  label: string;
  labelAr: string;
  ramGb: number;
  blurb: string;
  blurbAr: string;
  /** player slots a slider build gets at this RAM */
  players: number;
};

type TierCfg = Pick<PlanConfig, "minRamGb" | "maxRamGb" | "ramStepGb" | "maxPlayersPerGb">;

/** Target RAM per tier; `null` means "the smallest valid size". Targets are snapped onto the admin's min/max/step grid. */
const TIERS: { key: TierKey; label: string; labelAr: string; target: number | null; blurb: string; blurbAr: string }[] = [
  { key: "beginner", label: "Beginner", labelAr: "مبتدئ", target: null, blurb: "A first server for you and your friends", blurbAr: "أول سيرفر لك ولأصدقائك" },
  { key: "survival", label: "Survival", labelAr: "بقاء", target: 4, blurb: "Survival or SMP with a few plugins", blurbAr: "سيرفر بقاء أو SMP مع بعض الإضافات" },
  { key: "pvp", label: "PvP Pro", labelAr: "PvP محترف", target: 8, blurb: "Busy PvP with many plugins", blurbAr: "PvP مزدحم مع إضافات كثيرة" },
  { key: "network", label: "Network", labelAr: "شبكة", target: 16, blurb: "Big communities and heavy modpacks", blurbAr: "مجتمعات كبيرة ومودباكات ثقيلة" },
];

/**
 * Up to four shortcuts (Beginner / Survival / PvP Pro / Network).
 * - RAM is clamped to the plan's min / max / step grid.
 * - A tier that lands on a size an earlier tier already uses is dropped (e.g. when the max RAM is low).
 * - A tier above the RAM the pool can still sell is dropped.
 */
export function tierShortcuts(cfg: TierCfg, available: number): TierShortcut[] {
  if (!Number.isFinite(available) || available < cfg.minRamGb) return [];
  const seen = new Set<number>();
  const out: TierShortcut[] = [];
  for (const t of TIERS) {
    const ramGb = clampRam(t.target ?? cfg.minRamGb, cfg);
    if (ramGb > available || seen.has(ramGb)) continue;
    seen.add(ramGb);
    out.push({ key: t.key, label: t.label, labelAr: t.labelAr, ramGb, blurb: t.blurb, blurbAr: t.blurbAr, players: maxPlayersForRam(ramGb, cfg) });
  }
  return out;
}

/** Tier shortcuts minus any whose RAM an admin size chip already offers, so the picker never shows two cards for one size. */
export function tierShortcutsExcluding(cfg: TierCfg, available: number, chips: { ramGb: number }[]): TierShortcut[] {
  const taken = new Set(chips.map((c) => c.ramGb));
  return tierShortcuts(cfg, available).filter((t) => !taken.has(t.ramGb));
}

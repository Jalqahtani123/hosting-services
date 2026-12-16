/** One-line "what is this RAM good for" guidance shown under the configurator slider (pure, unit-tested). */
import type { PlanConfig } from "./plan-config";
import { maxPlayersForRam } from "./packages";

export type GuidanceBand = "tiny" | "small" | "medium" | "large" | "huge";

export type CapacityGuidance = {
  band: GuidanceBand;
  /** recommended player range [low, high], never above the player slots this RAM actually grants */
  players: [number, number];
  text: string;
  textAr: string;
};

const BANDS: { key: GuidanceBand; maxGb: number; lo: number; hi: number; en: string; ar: string }[] = [
  { key: "tiny", maxGb: 2, lo: 2, hi: 8, en: "small Vanilla or Paper servers with friends", ar: "سيرفرات Vanilla أو Paper صغيرة مع الأصدقاء" },
  { key: "small", maxGb: 4, lo: 5, hi: 15, en: "Paper SMP servers with a handful of plugins", ar: "سيرفرات Paper SMP مع بعض الإضافات" },
  { key: "medium", maxGb: 8, lo: 10, hi: 25, en: "medium Fabric/Paper servers", ar: "سيرفرات Fabric/Paper متوسطة" },
  { key: "large", maxGb: 12, lo: 25, hi: 50, en: "BoxPvP, minigames and light modpacks", ar: "BoxPvP والألعاب المصغرة والمودباكات الخفيفة" },
  { key: "huge", maxGb: 16, lo: 40, hi: 80, en: "big communities and large modpacks", ar: "المجتمعات الكبيرة والمودباكات الكبيرة" },
];
/** 17 GB and up */
const TOP = { key: "huge" as GuidanceBand, lo: 60, hi: 150, en: "networks and the heaviest modpacks", ar: "الشبكات وأثقل المودباكات" };

export function capacityGuidance(ramGb: number, cfg: Pick<PlanConfig, "maxPlayersPerGb">): CapacityGuidance {
  const ram = Number.isFinite(ramGb) ? Math.max(0, ramGb) : 0;
  const band = BANDS.find((b) => ram <= b.maxGb) ?? TOP;
  const slots = maxPlayersForRam(ram, cfg);
  const hi = Math.max(1, Math.min(band.hi, slots));
  const lo = Math.min(band.lo, hi);
  const range = lo === hi ? `up to ${hi}` : `${lo}-${hi}`;
  const rangeAr = lo === hi ? `حتى ${hi}` : `${lo}-${hi}`;
  return {
    band: band.key,
    players: [lo, hi],
    text: `Great for ${range} players or ${band.en}`,
    textAr: `مناسب لـ ${rangeAr} لاعباً أو ${band.ar}`,
  };
}

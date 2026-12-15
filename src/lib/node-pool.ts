/**
 * Default customer pool for the owner's host (Intel i7-11700: 8 cores / 16 threads, 32 GB RAM):
 * 24 GB RAM + 12 vCPU (threads) are sellable; 8 GB and 4 threads stay reserved for ZimaOS itself.
 * Pure so the seed and the unit tests share one rule.
 */
export const ZIMA_POOL_DEFAULTS = { maxRamGb: 24, maxVcpu: 12, reservedRamGb: 8, reservedThreads: 4 } as const;

/** RAM values an install could still carry from earlier defaults (whole-machine 32 GB or the old 16 GB demo value). */
const LEGACY_RAM_DEFAULTS = new Set([0, 16, 32]);

/**
 * What the seed may write to the ZimaOS Local node: only values that are unset or still at an old default.
 * Anything an admin chose on purpose is never overwritten.
 */
export function zimaPoolUpdates(node: { maxRamGb: number | null; maxVcpu: number | null }): { maxRamGb?: number; maxVcpu?: number } {
  const out: { maxRamGb?: number; maxVcpu?: number } = {};
  if (node.maxRamGb == null || LEGACY_RAM_DEFAULTS.has(node.maxRamGb)) {
    if (node.maxRamGb !== ZIMA_POOL_DEFAULTS.maxRamGb) out.maxRamGb = ZIMA_POOL_DEFAULTS.maxRamGb;
  }
  if (node.maxVcpu == null || node.maxVcpu === 0) out.maxVcpu = ZIMA_POOL_DEFAULTS.maxVcpu;
  return out;
}

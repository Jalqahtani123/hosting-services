/** Container memory helpers (pure, unit-tested). */

export type DockerMemoryStats = {
  usage?: number;
  limit?: number;
  stats?: { inactive_file?: number; total_inactive_file?: number; cache?: number; file?: number };
};

/**
 * Working-set bytes, the way `docker stats` reports it: cgroup usage minus reclaimable page cache.
 * cgroup v2 exposes `inactive_file`, v1 exposes `total_inactive_file` (or the older `cache`).
 */
export function workingSetBytes(m: DockerMemoryStats | undefined): number {
  const usage = m?.usage ?? 0;
  const s = m?.stats ?? {};
  const reclaimable = s.inactive_file ?? s.total_inactive_file ?? s.cache ?? 0;
  return Math.max(0, usage - reclaimable);
}

/**
 * Working set in MB, never above the server's purchased RAM. The container limit equals the plan (see dockerMemoryBytes),
 * but page cache and rounding can read marginally above it; customers must never see more than 100%.
 */
export function workingSetMb(m: DockerMemoryStats | undefined, ramGb: number): number {
  const mb = Math.round(workingSetBytes(m) / 1024 / 1024);
  return Math.min(Math.max(0, mb), Math.max(0, Math.round(ramGb * 1024)));
}

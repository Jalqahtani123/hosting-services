/** Pure capacity math (no DB access) so it can be unit-tested and used client-side. */

export type CapacitySnapshot = {
  maxSlots: number;
  maxRamGb: number;
  usedSlots: number;
  usedRamGb: number;
  remainingSlots: number;
  remainingRamGb: number;
};

export function computeCapacity(maxSlots: number, maxRamGb: number, servers: { ramGb: number }[]): CapacitySnapshot {
  const usedSlots = servers.length;
  const usedRamGb = servers.reduce((s, x) => s + x.ramGb, 0);
  return {
    maxSlots,
    maxRamGb,
    usedSlots,
    usedRamGb,
    remainingSlots: Math.max(0, maxSlots - usedSlots),
    remainingRamGb: Math.max(0, maxRamGb - usedRamGb),
  };
}

export type NodeCapacity = CapacitySnapshot & { id: string; name: string; status: string };

/** Customer hosting spots: how many servers may be sold at once (staff-only servers never use one). */
export type SpotSnapshot = { max: number; used: number; remaining: number };

export function computeSpots(maxSpots: number, usedSpots: number): SpotSnapshot {
  const max = Math.max(0, Math.floor(maxSpots));
  return { max, used: usedSpots, remaining: Math.max(0, max - usedSpots) };
}

export type EffectiveCapacity = {
  global: CapacitySnapshot;
  spots: SpotSnapshot;
  /** What a customer can actually order right now (global pool ∩ best online node) */
  remainingSlots: number;
  remainingRamGb: number;
  outOfStock: boolean;
};

export function effectiveCapacity(global: CapacitySnapshot, nodes: NodeCapacity[], spots?: SpotSnapshot): EffectiveCapacity {
  const online = nodes.filter((n) => n.status === "ONLINE" && n.remainingSlots > 0);
  const nodeSlots = online.reduce((s, n) => s + n.remainingSlots, 0);
  const nodeRam = online.reduce((m, n) => Math.max(m, n.remainingRamGb), 0);
  const spotSnap = spots ?? computeSpots(global.maxSlots, global.usedSlots);
  const remainingSlots = Math.min(global.remainingSlots, nodeSlots, spotSnap.remaining);
  const remainingRamGb = remainingSlots > 0 ? Math.min(global.remainingRamGb, nodeRam) : 0;
  return { global, spots: spotSnap, remainingSlots, remainingRamGb, outOfStock: remainingSlots === 0 || remainingRamGb < 1 };
}

/** Choose the online node with the most free RAM that fits the request. */
export function pickNode<T extends NodeCapacity>(nodes: T[], ramGb: number): T | null {
  const fits = nodes
    .filter((n) => n.status === "ONLINE" && n.remainingSlots > 0 && n.remainingRamGb >= ramGb)
    .sort((a, b) => b.remainingRamGb - a.remainingRamGb);
  return fits[0] ?? null;
}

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

export type EffectiveCapacity = {
  global: CapacitySnapshot;
  /** What a customer can actually order right now (global pool ∩ best online node) */
  remainingSlots: number;
  remainingRamGb: number;
  outOfStock: boolean;
};

export function effectiveCapacity(global: CapacitySnapshot, nodes: NodeCapacity[]): EffectiveCapacity {
  const online = nodes.filter((n) => n.status === "ONLINE" && n.remainingSlots > 0);
  const nodeSlots = online.reduce((s, n) => s + n.remainingSlots, 0);
  const nodeRam = online.reduce((m, n) => Math.max(m, n.remainingRamGb), 0);
  const remainingSlots = Math.min(global.remainingSlots, nodeSlots);
  const remainingRamGb = remainingSlots > 0 ? Math.min(global.remainingRamGb, nodeRam) : 0;
  return { global, remainingSlots, remainingRamGb, outOfStock: remainingSlots === 0 || remainingRamGb < 1 };
}

/** Choose the online node with the most free RAM that fits the request. */
export function pickNode<T extends NodeCapacity>(nodes: T[], ramGb: number): T | null {
  const fits = nodes
    .filter((n) => n.status === "ONLINE" && n.remainingSlots > 0 && n.remainingRamGb >= ramGb)
    .sort((a, b) => b.remainingRamGb - a.remainingRamGb);
  return fits[0] ?? null;
}

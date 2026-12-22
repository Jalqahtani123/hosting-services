/**
 * Port pools (pure).
 *   Customer hosting pool: Java TCP PORT_RANGE_START–PORT_RANGE_END (default 25600–25699)
 *                          Bedrock UDP BEDROCK_PORT_RANGE_START–BEDROCK_PORT_RANGE_END (default 19160–19259)
 *   Everything below the pool start is reserved for the owner's own network servers
 *   (Velocity, Lobby, Practice, BoxPvP, Lifesteal …) and is never handed to a customer.
 */

import { PANEL_PORT } from "./port-table";

export const DEFAULT_PORT_RANGE_START = 25600;
export const DEFAULT_PORT_RANGE_END = 25699;
export const DEFAULT_BEDROCK_RANGE_START = 19160;
export const DEFAULT_BEDROCK_RANGE_END = 19259;

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : fallback;
}

export type PortPool = { start: number; end: number; bedrockStart: number; bedrockEnd: number; publicIp: string | null };

/** The only pool shape that may reach the browser: plain range numbers, never publicIp or other env values. */
export type ClientPortPool = Pick<PortPool, "start" | "end" | "bedrockStart" | "bedrockEnd">;

export function portPoolConfig(env: Record<string, string | undefined> = process.env): PortPool {
  const start = num(env.PORT_RANGE_START, DEFAULT_PORT_RANGE_START);
  const end = Math.max(start, num(env.PORT_RANGE_END, DEFAULT_PORT_RANGE_END));
  const bedrockStart = num(env.BEDROCK_PORT_RANGE_START, DEFAULT_BEDROCK_RANGE_START);
  const bedrockEnd = Math.max(bedrockStart, num(env.BEDROCK_PORT_RANGE_END, bedrockStart + (end - start)));
  return { start, end, bedrockStart, bedrockEnd, publicIp: env.PUBLIC_IP ?? null };
}

export function clientPortPool(env: Record<string, string | undefined> = process.env): ClientPortPool {
  const { start, end, bedrockStart, bedrockEnd } = portPoolConfig(env);
  return { start, end, bedrockStart, bedrockEnd };
}

/** Bedrock UDP port paired with a Java port: same offset inside the range, so it's unique whenever the Java port is. */
export function bedrockPortFor(javaPort: number, rangeFrom: number, bedrockStart: number): number {
  return bedrockStart + Math.max(0, javaPort - rangeFrom);
}

export function isCustomerPort(port: number, pool: PortPool = portPoolConfig()): boolean {
  return Number.isInteger(port) && port >= pool.start && port <= pool.end;
}

/** Owner / network ports: anything below the customer pool. */
export function isOwnerReservedPort(port: number, pool: PortPool = portPoolConfig()): boolean {
  return Number.isInteger(port) && port > 0 && port < pool.start;
}

/**
 * The range a customer allocation on this node may use: the node's own range clamped into the
 * customer pool, so a misconfigured node can never hand out an owner-reserved port.
 */
export function customerRangeForNode(node: { portRangeFrom: number; portRangeTo: number }, pool: PortPool = portPoolConfig()): { from: number; to: number } | null {
  const from = Math.max(node.portRangeFrom, pool.start);
  const to = Math.min(node.portRangeTo, pool.end);
  return from <= to ? { from, to } : null;
}

/** Lowest free Java port in [from, to] (or `preferred` when free and inside), with its paired Bedrock port. */
export function pickCustomerPortPair(
  used: Set<number>,
  usedBedrock: Set<number>,
  range: { from: number; to: number },
  pool: PortPool,
  preferred?: number,
): { port: number; bedrockPort: number } | null {
  const ok = (p: number) => {
    const b = bedrockPortFor(p, pool.start, pool.bedrockStart);
    return p >= range.from && p <= range.to && !used.has(p) && !usedBedrock.has(b) && b <= pool.bedrockEnd;
  };
  if (preferred !== undefined && ok(preferred)) return { port: preferred, bedrockPort: bedrockPortFor(preferred, pool.start, pool.bedrockStart) };
  for (let p = range.from; p <= range.to; p++) if (ok(p)) return { port: p, bedrockPort: bedrockPortFor(p, pool.start, pool.bedrockStart) };
  return null;
}

/**
 * Port to store after a backend reports the port it really bound (Pterodactyl allocations, Docker, Crafty).
 * A customer server never adopts a port outside the customer pool (e.g. 25565 or an owner network port): the allocated one is kept.
 */
export function adoptReportedPort(current: number | null, reported: number | null | undefined, pool: PortPool = portPoolConfig()): number | null {
  if (reported === null || reported === undefined) return current;
  return isCustomerPort(reported, pool) ? reported : current;
}

/** Error text when a customer-owned (non-staff) server would sit on an owner/network port; null when fine. */
export function ownerPortConflict(port: number | null | undefined, ownerIsStaff: boolean, pool: PortPool = portPoolConfig()): string | null {
  if (port === null || port === undefined) return null;
  // The panel's own port is never a game port, whoever owns the server.
  if (port === PANEL_PORT) return `Port ${port} is used by the panel itself.`;
  if (ownerIsStaff) return null;
  return isOwnerReservedPort(port, pool) ? `Port ${port} is reserved for the network's own servers, customer servers use ${pool.start}–${pool.end}.` : null;
}

/** Serializable view of the customer pool for client forms: the global pool plus each node's clamped customer range (null = none). */
export type PortPoolView = { start: number; end: number; nodes: Record<string, { from: number; to: number } | null> };

export function portPoolView(nodes: { id: string; portRangeFrom: number; portRangeTo: number }[], pool: PortPool = portPoolConfig()): PortPoolView {
  return { start: pool.start, end: pool.end, nodes: Object.fromEntries(nodes.map((n) => [n.id, customerRangeForNode(n, pool)])) };
}

/**
 * Advisory text for an admin-entered port that sits outside the customer range (the node's, else the global pool).
 * Empty / non-numeric / unset ports give null. This never blocks saving.
 */
export function outsidePoolWarning(port: unknown, view: PortPoolView, nodeId?: string | null): string | null {
  if (typeof port !== "number" || !Number.isInteger(port) || port <= 0) return null;
  const range = nodeId && nodeId in view.nodes ? view.nodes[nodeId] : { from: view.start, to: view.end };
  if (range && port >= range.from && port <= range.to) return null;
  const r = range ?? { from: view.start, to: view.end };
  return `Outside customer pool ${r.from}–${r.to}, players may not reach it`;
}

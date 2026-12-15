/** Pure merge / classification logic for the multi-source port scanner (unit-tested). */
import { bedrockPortFor, isCustomerPort, isOwnerReservedPort, type PortPool } from "./ports";

export type PortSource = "database" | "crafty" | "docker";
export type PortClaim = { port: number; protocol: "tcp" | "udp"; source: PortSource; label: string; serverId?: string };
export type PortRow = {
  port: number;
  protocol: "tcp" | "udp";
  zone: "owner" | "customer" | "outside";
  claims: PortClaim[];
  /** more than one distinct server claims it */
  conflict: boolean;
};

export function zoneFor(port: number, protocol: "tcp" | "udp", pool: PortPool): PortRow["zone"] {
  if (protocol === "tcp") return isCustomerPort(port, pool) ? "customer" : isOwnerReservedPort(port, pool) ? "owner" : "outside";
  return port >= pool.bedrockStart && port <= pool.bedrockEnd ? "customer" : port < pool.bedrockStart ? "owner" : "outside";
}

/** Same server seen by several sources is one claim; two different servers on one port is a conflict. */
export function mergeClaims(claims: PortClaim[], pool: PortPool): PortRow[] {
  const map = new Map<string, PortClaim[]>();
  for (const c of claims) {
    const k = `${c.protocol}:${c.port}`;
    map.set(k, [...(map.get(k) ?? []), c]);
  }
  return [...map.entries()]
    .map(([k, list]) => {
      const [protocol, p] = k.split(":") as ["tcp" | "udp", string];
      const port = Number(p);
      const identities = new Set(list.map((c) => c.serverId ?? `${c.source}:${c.label.toLowerCase()}`));
      // A database server and its own Crafty / Docker runtime are the same server.
      const dbIds = new Set(list.filter((c) => c.source === "database").map((c) => c.serverId));
      const runtimeOnly = list.filter((c) => c.source !== "database" && !(c.serverId && dbIds.has(c.serverId)));
      const conflict = dbIds.size > 1 || (dbIds.size >= 1 && runtimeOnly.length > 0 && identities.size > dbIds.size) || (dbIds.size === 0 && new Set(runtimeOnly.map((c) => c.label.toLowerCase())).size > 1);
      return { port, protocol, zone: zoneFor(port, protocol, pool), claims: list, conflict };
    })
    .sort((a, b) => a.protocol.localeCompare(b.protocol) || a.port - b.port);
}

/** Lowest customer Java port free in every source (with a free paired Bedrock port). */
export function nextFreeCustomerPort(rows: PortRow[], pool: PortPool): { port: number; bedrockPort: number } | null {
  const tcp = new Set(rows.filter((r) => r.protocol === "tcp").map((r) => r.port));
  const udp = new Set(rows.filter((r) => r.protocol === "udp").map((r) => r.port));
  for (let p = pool.start; p <= pool.end; p++) {
    const b = bedrockPortFor(p, pool.start, pool.bedrockStart);
    if (!tcp.has(p) && !udp.has(b)) return { port: p, bedrockPort: b };
  }
  return null;
}

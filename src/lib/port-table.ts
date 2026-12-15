/** Pure view-model logic for the /admin/ports Range Bar and active-ports table (unit-tested). */
import type { PortClaim, PortRow, PortSource } from "./port-scan-core";
import type { PortPool } from "./ports";

/** Minecraft / Crafty / Panel ports shown by default in the owner-reserved zone. */
export const MINECRAFT_RESERVED_FROM = 19132;
export const MINECRAFT_RESERVED_TO = 25599;
export const PANEL_PORT = 3084;

/** True for ports that belong to Minecraft servers, Crafty or this panel (everything else is "other ZimaOS containers"). */
export function isMinecraftOrPanelPort(port: number): boolean {
  return (port >= MINECRAFT_RESERVED_FROM && port <= MINECRAFT_RESERVED_TO) || port === PANEL_PORT;
}

export type RangeBarSide = { start: number; end: number; used: number; total: number; free: number; pct: number };
export type RangeBarModel = {
  tcp: RangeBarSide;
  udp: RangeBarSide;
  /** "37 / 100 used" */
  usedLabel: string;
  /** "Next free: 25637 / Bedrock 19197" or "No free port" */
  nextLabel: string;
  /** "37 / 100 used • Next free: 25637 / Bedrock 19197" */
  summary: string;
};

function side(rows: PortRow[], protocol: "tcp" | "udp", start: number, end: number): RangeBarSide {
  const total = Math.max(0, end - start + 1);
  const used = new Set(rows.filter((r) => r.protocol === protocol && r.port >= start && r.port <= end).map((r) => r.port)).size;
  return { start, end, used, total, free: Math.max(0, total - used), pct: total ? Math.min(100, Math.round((used / total) * 100)) : 0 };
}

export function rangeBarModel(scan: { rows: PortRow[]; pool: PortPool; next: { port: number; bedrockPort: number } | null }): RangeBarModel {
  const { pool } = scan;
  const tcp = side(scan.rows, "tcp", pool.start, pool.end);
  const udp = side(scan.rows, "udp", pool.bedrockStart, pool.bedrockEnd);
  const usedLabel = `${tcp.used} / ${tcp.total} used`;
  const nextLabel = scan.next ? `Next free: ${scan.next.port} / Bedrock ${scan.next.bedrockPort}` : "No free port";
  return { tcp, udp, usedLabel, nextLabel, summary: `${usedLabel} • ${nextLabel}` };
}

export type ServerInfo = { name: string; owner: string | null; status: string };
export type PortEntryStatus = "active" | "conflict";
export type PortEntry = {
  key: string;
  /** Java / primary port (for a UDP-only owner row, the UDP port itself) */
  port: number;
  protocol: "tcp" | "udp";
  bedrockPort: number | null;
  zone: PortRow["zone"];
  /** label(s) of whatever holds the port */
  server: string;
  serverId: string | null;
  owner: string | null;
  /** server lifecycle status when known (website database), else null */
  serverStatus: string | null;
  status: PortEntryStatus;
  sources: PortSource[];
};

const uniq = <T,>(xs: T[]) => [...new Set(xs)];

function entryFrom(row: PortRow, bedrockPort: number | null, udpRow: PortRow | undefined, info: Record<string, ServerInfo>): PortEntry {
  const claims: PortClaim[] = [...row.claims, ...(udpRow?.claims ?? [])];
  const dbClaim = claims.find((c) => c.serverId && info[c.serverId]);
  const serverId = dbClaim?.serverId ?? claims.find((c) => c.serverId)?.serverId ?? null;
  const known = serverId ? info[serverId] : undefined;
  return {
    key: `${row.protocol}:${row.port}`,
    port: row.port,
    protocol: row.protocol,
    bedrockPort,
    zone: row.zone,
    server: known?.name ?? uniq(claims.map((c) => c.label)).join(", "),
    serverId,
    owner: known?.owner ?? null,
    serverStatus: known?.status ?? null,
    status: row.conflict || !!udpRow?.conflict ? "conflict" : "active",
    sources: uniq(claims.map((c) => c.source)),
  };
}

/**
 * One entry per bound Java port in the customer pool (paired with its Bedrock UDP port), a UDP-only entry for a
 * pool Bedrock port whose Java port is free, and one entry per owner / outside-the-pool row.
 */
export function buildPortEntries(rows: PortRow[], pool: PortPool, info: Record<string, ServerInfo> = {}): PortEntry[] {
  const udp = new Map(rows.filter((r) => r.protocol === "udp").map((r) => [r.port, r]));
  const out: PortEntry[] = [];
  const pairedUdp = new Set<number>();
  for (const r of rows) {
    if (r.protocol !== "tcp") continue;
    if (r.zone === "customer") {
      const b = pool.bedrockStart + (r.port - pool.start);
      const u = udp.get(b);
      if (u) pairedUdp.add(b);
      out.push(entryFrom(r, b, u, info));
    } else {
      out.push(entryFrom(r, null, undefined, info));
    }
  }
  for (const r of rows) {
    if (r.protocol !== "udp" || pairedUdp.has(r.port)) continue;
    if (r.zone === "customer") {
      out.push({ ...entryFrom(r, r.port, undefined, info), port: pool.start + (r.port - pool.bedrockStart), protocol: "tcp", key: `udp:${r.port}` });
    } else {
      out.push(entryFrom(r, null, undefined, info));
    }
  }
  return out.sort((a, b) => (a.zone === "customer" ? 0 : 1) - (b.zone === "customer" ? 0 : 1) || a.port - b.port || a.protocol.localeCompare(b.protocol));
}

/** Customer-pool entries always show; owner / outside entries show by default only for Minecraft / Crafty / Panel ports. */
export function splitReservedEntries(entries: PortEntry[]): { primary: PortEntry[]; other: PortEntry[] } {
  const primary: PortEntry[] = [];
  const other: PortEntry[] = [];
  for (const e of entries) (e.zone === "customer" || isMinecraftOrPanelPort(e.port) ? primary : other).push(e);
  return { primary, other };
}

export type PortFilter = { query?: string; source?: PortSource | "all"; status?: PortEntryStatus | "all"; zone?: "customer" | "reserved" | "all" };

export function filterPortEntries(entries: PortEntry[], f: PortFilter): PortEntry[] {
  const q = (f.query ?? "").trim().toLowerCase();
  return entries.filter((e) => {
    if (f.source && f.source !== "all" && !e.sources.includes(f.source)) return false;
    if (f.status && f.status !== "all" && e.status !== f.status) return false;
    if (f.zone === "customer" && e.zone !== "customer") return false;
    if (f.zone === "reserved" && e.zone === "customer") return false;
    if (!q) return true;
    return [String(e.port), e.bedrockPort === null ? "" : String(e.bedrockPort), e.server, e.owner ?? "", e.serverStatus ?? ""].some((v) => v.toLowerCase().includes(q));
  });
}

export type PortSortKey = "port" | "server" | "owner" | "status";

export function sortPortEntries(entries: PortEntry[], key: PortSortKey, dir: "asc" | "desc" = "asc"): PortEntry[] {
  const sign = dir === "asc" ? 1 : -1;
  const text = (e: PortEntry) => (key === "server" ? e.server : key === "owner" ? (e.owner ?? "") : e.status).toLowerCase();
  return [...entries].sort((a, b) => {
    const c = key === "port" ? a.port - b.port : text(a).localeCompare(text(b)) || a.port - b.port;
    return c * sign;
  });
}

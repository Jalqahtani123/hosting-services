/** Pure diff between what the database says DNS should be and what Cloudflare actually holds (unit-tested). */
import { fqdn } from "./dns-payload";

export const DNS_COMMENT = "mc-hosting: game server";

export type DesiredServer = {
  serverId: string;
  name: string;
  subdomain: string;
  ip: string | null;
  port: number | null;
  dnsARecordId?: string | null;
  dnsSrvRecordId?: string | null;
};

export type CfRecord = {
  id: string;
  type: string;
  name: string;
  content?: string;
  data?: { port?: number; target?: string } | null;
  comment?: string | null;
};

export type DriftKind = "missing_a" | "missing_srv" | "wrong_ip" | "wrong_port" | "stale_id" | "no_target" | "orphan";

export type DriftRow = {
  kind: DriftKind;
  serverId?: string;
  serverName?: string;
  recordId?: string;
  host: string;
  detail: string;
};

export const DRIFT_LABEL: Record<DriftKind, string> = {
  missing_a: "A record missing",
  missing_srv: "SRV record missing",
  wrong_ip: "Wrong IP",
  wrong_port: "Wrong port",
  stale_id: "Stored record id out of date",
  no_target: "Server has no IP / port",
  orphan: "Orphan record",
};

export function diffDns(servers: DesiredServer[], records: CfRecord[], domain: string): DriftRow[] {
  const rows: DriftRow[] = [];
  const byKey = new Map<string, CfRecord>();
  for (const r of records) byKey.set(`${r.type}:${r.name.toLowerCase()}`, r);
  const expected = new Set<string>();

  for (const s of servers) {
    const host = fqdn(s.subdomain, domain);
    const srvName = `_minecraft._tcp.${host}`;
    expected.add(`A:${host}`);
    expected.add(`SRV:${srvName}`);
    const base = { serverId: s.serverId, serverName: s.name, host };
    if (!s.ip || !s.port) {
      rows.push({ ...base, kind: "no_target", detail: "Server has no public IP or port yet" });
      continue;
    }
    const a = byKey.get(`A:${host}`);
    if (!a) rows.push({ ...base, kind: "missing_a", detail: `Expected ${host} → ${s.ip}` });
    else {
      if (a.content !== s.ip) rows.push({ ...base, kind: "wrong_ip", recordId: a.id, detail: `${host} points to ${a.content ?? "?"}, expected ${s.ip}` });
      if (s.dnsARecordId && s.dnsARecordId !== a.id) rows.push({ ...base, kind: "stale_id", recordId: a.id, detail: "Stored A record id differs from Cloudflare" });
    }
    const srv = byKey.get(`SRV:${srvName}`);
    if (!srv) rows.push({ ...base, kind: "missing_srv", detail: `Expected ${srvName} → port ${s.port}` });
    else {
      if (Number(srv.data?.port) !== s.port) rows.push({ ...base, kind: "wrong_port", recordId: srv.id, detail: `SRV uses port ${srv.data?.port ?? "?"}, expected ${s.port}` });
      if (s.dnsSrvRecordId && s.dnsSrvRecordId !== srv.id) rows.push({ ...base, kind: "stale_id", recordId: srv.id, detail: "Stored SRV record id differs from Cloudflare" });
    }
  }

  // Only records this panel created (tagged with our comment) can be orphans — never touch anyone else's DNS.
  for (const r of records) {
    if (r.comment !== DNS_COMMENT) continue;
    if (!expected.has(`${r.type}:${r.name.toLowerCase()}`)) {
      rows.push({ kind: "orphan", recordId: r.id, host: r.name, detail: `${r.type} record with no matching server` });
    }
  }
  return rows;
}

/** Distinct server ids that need a re-sync. */
export function serversToRepair(rows: DriftRow[]): string[] {
  return [...new Set(rows.filter((r) => r.serverId).map((r) => r.serverId!))];
}

export function orphanIds(rows: DriftRow[]): string[] {
  return rows.filter((r) => r.kind === "orphan" && r.recordId).map((r) => r.recordId!);
}

/** A sync that has been PENDING for longer than this is assumed lost (crash / timeout) and is retried. */
export const DNS_PENDING_STALE_MS = 5 * 60_000;

/** Ids of servers stuck in PENDING since before the stale threshold (uses the row's updatedAt). */
export function stalePendingDnsIds(servers: { id: string; dnsStatus: string | null; updatedAt: Date }[], now = Date.now()): string[] {
  return servers.filter((s) => s.dnsStatus === "PENDING" && now - s.updatedAt.getTime() > DNS_PENDING_STALE_MS).map((s) => s.id);
}

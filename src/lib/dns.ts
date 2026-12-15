import "server-only";
import { prisma } from "./prisma";
import { aRecord, DNS_SYNC_TIMEOUT_MS, fqdn, srvRecord } from "./dns-payload";
import { DNS_COMMENT, diffDns, orphanIds, serversToRepair, stalePendingDnsIds, type CfRecord, type DriftRow } from "./dns-drift";

/**
 * Cloudflare DNS automation for <subdomain>.<domainSuffix>:
 *   CLOUDFLARE_API_TOKEN (Zone → DNS → Edit) + CLOUDFLARE_ZONE_ID
 * Records are unproxied (game traffic can't go through Cloudflare's HTTP proxy), TTL 60.
 */
export function cloudflareConfigured(): boolean {
  return !!(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ZONE_ID);
}

type CfResult<T> = { success: boolean; errors?: { code: number; message: string }[]; result: T };

async function cf<T>(method: string, path: string, body?: unknown): Promise<{ status: number; json: CfResult<T> }> {
  const res = await fetch(`${process.env.CLOUDFLARE_API_BASE || "https://api.cloudflare.com/client/v4"}/zones/${process.env.CLOUDFLARE_ZONE_ID}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({ success: false, errors: [{ code: res.status, message: res.statusText }] }))) as CfResult<T>;
  return { status: res.status, json };
}

function cfError(json: CfResult<unknown>): string {
  return json.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") || "Cloudflare request failed";
}

type Rec = { id: string; name: string; type: string };

/** Update the record we know about, else adopt one with the same name, else create it. */
async function upsert(storedId: string | null, body: { type: string; name: string }): Promise<string> {
  if (storedId) {
    const r = await cf<Rec>("PUT", `/dns_records/${storedId}`, body);
    if (r.json.success) return r.json.result.id;
    if (r.status !== 404) throw new Error(cfError(r.json));
  }
  const found = await cf<Rec[]>("GET", `/dns_records?type=${body.type}&name=${encodeURIComponent(body.name)}`);
  if (found.json.success && found.json.result.length) {
    const r = await cf<Rec>("PUT", `/dns_records/${found.json.result[0].id}`, body);
    if (!r.json.success) throw new Error(cfError(r.json));
    return r.json.result.id;
  }
  const created = await cf<Rec>("POST", "/dns_records", body);
  if (!created.json.success) throw new Error(cfError(created.json));
  return created.json.result.id;
}

async function remove(id: string | null) {
  if (!id) return;
  const r = await cf("DELETE", `/dns_records/${id}`);
  if (!r.json.success && r.status !== 404) throw new Error(cfError(r.json));
}

/** Creates / updates (or removes when the subdomain is gone) the A + SRV records for a server. */
export async function syncServerDns(serverId: string): Promise<{ status: string; error?: string }> {
  const server = await prisma.server.findUnique({ where: { id: serverId }, include: { node: true } });
  if (!server) return { status: "MISSING" };
  if (!cloudflareConfigured()) {
    if (server.subdomain) await prisma.server.update({ where: { id: serverId }, data: { dnsStatus: "DISABLED", dnsError: null } });
    return { status: "DISABLED" };
  }
  try {
    if (!server.subdomain || server.status === "TERMINATED" || server.status === "ARCHIVED") {
      await remove(server.dnsSrvRecordId);
      await remove(server.dnsARecordId);
      await prisma.server.update({ where: { id: serverId }, data: { dnsARecordId: null, dnsSrvRecordId: null, dnsStatus: null, dnsError: null } });
      return { status: "REMOVED" };
    }
    const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    const ip = server.numericIp ?? server.node?.publicIp ?? process.env.PUBLIC_IP;
    if (!ip || !server.port) throw new Error("Server has no public IP / port yet");
    const aId = await upsert(server.dnsARecordId, aRecord(server.subdomain, settings.domainSuffix, ip));
    const srvId = await upsert(server.dnsSrvRecordId, srvRecord(server.subdomain, settings.domainSuffix, server.port));
    await prisma.server.update({ where: { id: serverId }, data: { dnsARecordId: aId, dnsSrvRecordId: srvId, dnsStatus: "ACTIVE", dnsError: null } });
    return { status: "ACTIVE" };
  } catch (err) {
    const error = err instanceof Error ? err.message : "DNS sync failed";
    console.error(`[dns] ${serverId}: ${error}`);
    await prisma.server.update({ where: { id: serverId }, data: { dnsStatus: "ERROR", dnsError: error.slice(0, 300) } }).catch(() => undefined);
    return { status: "ERROR", error };
  }
}

/** Marks a server's DNS as PENDING before a sync starts (no-op when Cloudflare is off or there is no subdomain). */
export async function markDnsPending(serverId: string): Promise<void> {
  if (!cloudflareConfigured()) return;
  await prisma.server.updateMany({ where: { id: serverId, subdomain: { not: null } }, data: { dnsStatus: "PENDING", dnsError: null } });
}

/**
 * Marks DNS PENDING, then syncs with a hard cap so the calling request returns fast. If the cap is hit the badge keeps
 * saying "Syncing DNS" and the background sync settles it to ACTIVE / ERROR. Never throws.
 */
export async function syncDnsBounded(serverId: string, capMs = DNS_SYNC_TIMEOUT_MS): Promise<void> {
  await markDnsPending(serverId).catch((err) => console.error("[dns] pending mark failed", err));
  await Promise.race([
    syncServerDns(serverId).catch((err) => console.error("[dns] sync failed", err)),
    new Promise((resolve) => setTimeout(resolve, capMs)),
  ]);
}

/** Re-runs the sync for servers whose PENDING status went stale (the original sync died or timed out). */
export async function retryStalePendingDns(now = Date.now()): Promise<string[]> {
  const pending = await prisma.server.findMany({ where: { dnsStatus: "PENDING" }, select: { id: true, dnsStatus: true, updatedAt: true } });
  const ids = stalePendingDnsIds(pending, now);
  for (const id of ids) await syncServerDns(id);
  return ids;
}

/** Called before a server is deleted: removes its records using the stored ids. */
export async function removeServerDns(server: { dnsARecordId: string | null; dnsSrvRecordId: string | null }) {
  if (!cloudflareConfigured()) return;
  try {
    await remove(server.dnsSrvRecordId);
    await remove(server.dnsARecordId);
  } catch (err) {
    console.error("[dns] remove failed", err);
  }
}

export { fqdn };

/* ───────────── Drift detection & repair (ADMIN, Operations) ───────────── */

async function listGameRecords(): Promise<CfRecord[]> {
  const out: CfRecord[] = [];
  for (const type of ["A", "SRV"]) {
    for (let page = 1; page <= 20; page++) {
      const r = await cf<CfRecord[]>("GET", `/dns_records?type=${type}&per_page=500&page=${page}`);
      if (!r.json.success) throw new Error(cfError(r.json));
      out.push(...r.json.result);
      if (r.json.result.length < 500) break;
    }
  }
  return out;
}

export type DnsDriftReport = { configured: boolean; checked: number; rows: DriftRow[]; scannedAt: string };

export async function scanDnsDrift(): Promise<DnsDriftReport> {
  const scannedAt = new Date().toISOString();
  if (!cloudflareConfigured()) return { configured: false, checked: 0, rows: [], scannedAt };
  const [settings, servers, records] = await Promise.all([
    prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } }),
    prisma.server.findMany({
      where: { subdomain: { not: null }, status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" } },
      include: { node: true },
    }),
    listGameRecords(),
  ]);
  const desired = servers.map((s) => ({
    serverId: s.id,
    name: s.name,
    subdomain: s.subdomain!,
    ip: s.numericIp ?? s.node?.publicIp ?? process.env.PUBLIC_IP ?? null,
    port: s.port,
    dnsARecordId: s.dnsARecordId,
    dnsSrvRecordId: s.dnsSrvRecordId,
  }));
  return { configured: true, checked: desired.length, rows: diffDns(desired, records, settings.domainSuffix), scannedAt };
}

/** Re-runs syncServerDns for every drifted server and deletes orphan records that carry the panel's comment. */
export async function repairDnsDrift(): Promise<{ repaired: number; failed: number; orphansRemoved: number; errors: string[] }> {
  const report = await scanDnsDrift();
  if (!report.configured) return { repaired: 0, failed: 0, orphansRemoved: 0, errors: [] };
  const errors: string[] = [];
  let repaired = 0;
  let failed = 0;
  const stale = await retryStalePendingDns();
  const toRepair = serversToRepair(report.rows).filter((id) => !stale.includes(id));
  for (const id of toRepair) {
    const res = await syncServerDns(id);
    if (res.status === "ACTIVE" || res.status === "REMOVED") repaired++;
    else {
      failed++;
      errors.push(`${id}: ${res.error ?? res.status}`);
    }
  }
  let orphansRemoved = 0;
  for (const id of orphanIds(report.rows)) {
    try {
      await remove(id);
      orphansRemoved++;
    } catch (err) {
      errors.push(`orphan ${id}: ${err instanceof Error ? err.message : "delete failed"}`);
    }
  }
  return { repaired, failed, orphansRemoved, errors };
}

export { DNS_COMMENT };

import "server-only";
import { prisma } from "./prisma";
import { portPoolConfig } from "./ports";
import { craftyConfigured, listCraftyServers } from "./crafty";
import { dockerPublishedPorts } from "./provisioner/docker";
import { serverContainerName } from "./server-paths";
import { mergeClaims, nextFreeCustomerPort, type PortClaim, type PortRow } from "./port-scan-core";

export type PortScan = {
  scannedAt: string;
  pool: ReturnType<typeof portPoolConfig>;
  rows: PortRow[];
  next: { port: number; bedrockPort: number } | null;
  sources: { database: boolean; crafty: "ok" | "off" | "error"; docker: "ok" | "off" };
  errors: string[];
};

/**
 * Bound / reserved ports from three sources:
 *   1. PostgreSQL servers that still exist (active, suspended, grace, staff-only),
 *   2. live Crafty Controller servers (server_port),
 *   3. live Docker containers on this host (when the socket is mounted).
 */
export async function scanPorts(): Promise<PortScan> {
  const pool = portPoolConfig();
  const claims: PortClaim[] = [];
  const errors: string[] = [];
  const servers = await prisma.server.findMany({
    where: { port: { not: null }, status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" } },
    select: { id: true, slug: true, name: true, port: true, bedrockPort: true, craftyId: true, containerId: true, isExternal: true },
  });
  for (const s of servers) {
    if (s.isExternal) continue; // lives on someone else's IP
    claims.push({ port: s.port!, protocol: "tcp", source: "database", label: s.name, serverId: s.id });
    if (s.bedrockPort) claims.push({ port: s.bedrockPort, protocol: "udp", source: "database", label: s.name, serverId: s.id });
  }
  const byCrafty = new Map(servers.filter((s) => s.craftyId).map((s) => [s.craftyId!, s.id]));

  let crafty: PortScan["sources"]["crafty"] = "off";
  if (craftyConfigured()) {
    const res = await listCraftyServers();
    if (res.error) {
      crafty = "error";
      errors.push(`Crafty: ${res.error}`);
    } else {
      crafty = "ok";
      for (const c of res.servers) if (c.port) claims.push({ port: c.port, protocol: "tcp", source: "crafty", label: c.name, serverId: byCrafty.get(c.id) });
    }
  }

  let docker: PortScan["sources"]["docker"] = "off";
  try {
    const containers = await dockerPublishedPorts();
    docker = "ok";
    for (const c of containers) {
      const serverId = servers.find((s) => (s.containerId && c.id.startsWith(s.containerId)) || c.name === serverContainerName(s))?.id;
      for (const p of c.tcp) claims.push({ port: p, protocol: "tcp", source: "docker", label: c.name, serverId });
      for (const p of c.udp) claims.push({ port: p, protocol: "udp", source: "docker", label: c.name, serverId });
    }
  } catch {
    docker = "off";
  }

  const rows = mergeClaims(claims, pool);
  return { scannedAt: new Date().toISOString(), pool, rows, next: nextFreeCustomerPort(rows, pool), sources: { database: true, crafty, docker }, errors };
}

/** Ports bound outside the database (Crafty / Docker) — passed to allocatePorts() so checkout never collides. */
export async function liveUsedPorts(): Promise<{ tcp: number[]; udp: number[] }> {
  const scan = await scanPorts();
  const live = scan.rows.filter((r) => r.claims.some((c) => c.source !== "database"));
  return { tcp: live.filter((r) => r.protocol === "tcp").map((r) => r.port), udp: live.filter((r) => r.protocol === "udp").map((r) => r.port) };
}

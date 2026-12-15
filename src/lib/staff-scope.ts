import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "./prisma";
import { canStaffAccessServer, hasAllServers, staffServerFilter, type StaffServerWhere } from "./staff-server-access";
import { scanPorts, type PortScan } from "./port-scan";
import { scopePortRows } from "./port-scan-scope";

/** Prisma `where` for Server queries scoped to this viewer (`{}` for ADMIN / staff with All). */
export function serverScope(user: User): StaffServerWhere {
  return staffServerFilter(user);
}

/** Throws "Server not found" (never "forbidden") when staff reach for an unassigned server. */
export function assertServerInScope(user: User, serverId: string): void {
  if (!canStaffAccessServer(user, serverId)) throw new Error("Server not found");
}

/** Crafty ids → panel servers: staff may only act on a Crafty server whose panel record is in their scope. */
export async function assertCraftyInScope(user: User, craftyId: string): Promise<void> {
  if (hasAllServers(user)) return;
  const row = await prisma.server.findFirst({ where: { craftyId, ...staffServerFilter(user) }, select: { id: true } });
  if (!row) throw new Error("Server not found");
}

/** The ports map for one viewer (staff with a limited scope only see ports of their own servers). */
export async function scanPortsFor(user: User): Promise<PortScan> {
  const scan = await scanPorts();
  const filter = staffServerFilter(user);
  if (!("id" in filter)) return scan;
  return { ...scan, rows: scopePortRows(scan.rows, filter), next: null };
}

import "server-only";
import { prisma } from "./prisma";
import { portPoolConfig } from "./ports";
import { getSettings } from "./settings";
import { maskEmailForStaff, type StaffPermissionSet } from "./rbac-types";
import { vcpuStatus, type VcpuStatus } from "./vcpu-status";
import { planLabel, splitCraftyFleet, type SiteServerRow } from "./crafty-fleet";
import type { CraftyServer } from "./crafty-parse";
import { staffServerFilter, type ServerScopeUser } from "./staff-server-access";

export type CustomerCraftyRow = {
  crafty: CraftyServer;
  site: { serverId: string; name: string; owner: string; plan: string; vcpu: VcpuStatus; expiresAt: string | null; staffOnly: boolean; external: boolean } | null;
};
export type OwnerCraftyRow = CraftyServer & { showcaseSlug: string | null };
export type CraftyFeed = {
  mode: "unconfigured" | "live";
  error?: string;
  customer: CustomerCraftyRow[];
  owner: OwnerCraftyRow[];
  showcases: { slug: string; name: string; craftyServerId: string | null }[];
  can: { control: boolean; kill: boolean; link: boolean; showcase: boolean };
};

/** Assembles the monitor feed for one viewer: owner names are masked per the viewer's permissions. */
export async function buildFleetFeed(fleet: { mode: "unconfigured" | "live"; servers: CraftyServer[]; error?: string }, perms: StaffPermissionSet, isAdmin: boolean, viewer?: ServerScopeUser): Promise<CraftyFeed> {
  const scope = viewer ? staffServerFilter(viewer) : {};
  const limited = "id" in scope;
  const [rows, showcases, settings] = await Promise.all([
    prisma.server.findMany({
      where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" }, OR: [{ craftyId: { not: null } }, { port: { not: null } }], ...scope },
      select: { id: true, name: true, craftyId: true, port: true, monthlyPrice: true, ramGb: true, cpuCores: true, vcpuCount: true, expiresAt: true, staffOnly: true, isExternal: true, owner: { select: { name: true, email: true } } },
    }),
    prisma.networkShowcaseServer.findMany({ select: { slug: true, nameEn: true, craftyServerId: true }, orderBy: { sortOrder: "asc" } }),
    getSettings(),
  ]);
  const site: SiteServerRow[] = rows.map((r) => ({ id: r.id, name: r.name, craftyId: r.craftyId, port: r.port, monthlyPrice: r.monthlyPrice, ramGb: r.ramGb, cpuCores: r.cpuCores, vcpuCount: r.vcpuCount, expiresAt: r.expiresAt, staffOnly: r.staffOnly, isExternal: r.isExternal, ownerName: r.owner.name, ownerEmail: r.owner.email }));
  // Limited staff only see Crafty servers that belong to a panel server they are assigned to.
  const allowedCrafty = new Set(site.map((r) => r.craftyId).filter((x): x is string => !!x));
  const visibleFleet = limited ? fleet.servers.filter((c) => allowedCrafty.has(c.id)) : fleet.servers;
  const split = splitCraftyFleet(visibleFleet, site, portPoolConfig());
  const bySlug = new Map(showcases.filter((s) => s.craftyServerId).map((s) => [s.craftyServerId!, s.slug]));
  return {
    mode: fleet.mode,
    error: fleet.error,
    customer: split.customer.map(({ crafty, site: s }) => ({
      crafty: { ...crafty, executionCommand: null },
      site: s
        ? {
            serverId: s.id,
            name: s.name,
            owner: s.ownerName?.trim() || maskEmailForStaff(s.ownerEmail, perms),
            plan: planLabel(s.ramGb, s.monthlyPrice, settings.currency),
            vcpu: vcpuStatus({ provisioner: "CRAFTY", vcpuCount: s.vcpuCount, cpuCores: s.cpuCores ?? 2, craftyCommand: crafty.executionCommand }),
            expiresAt: s.expiresAt ? new Date(s.expiresAt).toISOString() : null,
            staffOnly: s.staffOnly,
            external: !!s.isExternal,
          }
        : null,
    })),
    owner: split.owner.map((c) => ({ ...c, executionCommand: null, showcaseSlug: bySlug.get(c.id) ?? null })),
    showcases: limited ? [] : showcases.map((s) => ({ slug: s.slug, name: s.nameEn, craftyServerId: s.craftyServerId })),
    can: { control: perms.canControlCraftyServers, kill: perms.canKillServer, link: isAdmin, showcase: perms.canManageNetworkShowcase },
  };
}

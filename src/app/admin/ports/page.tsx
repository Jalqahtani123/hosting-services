import type { Metadata } from "next";
import { pageGate } from "@/lib/page-gate";
import { scanPortsFor } from "@/lib/staff-scope";
import { prisma } from "@/lib/prisma";
import { maskEmailForStaff } from "@/lib/rbac-types";
import type { ServerInfo } from "@/lib/port-table";
import { PortMap } from "@/components/admin/port-map";

export const metadata: Metadata = { title: "Ports & server map" };
export const dynamic = "force-dynamic";

export default async function PortsPage() {
  const { user, perms } = await pageGate("canViewPortScanner");
  const initial = await scanPortsFor(user);
  const ids = [...new Set(initial.rows.flatMap((r) => r.claims.map((c) => c.serverId).filter((x): x is string => !!x)))];
  const servers = ids.length
    ? await prisma.server.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true, owner: { select: { name: true, email: true } } } })
    : [];
  // Owner names / emails go through the same staff masking as the rest of the admin area.
  const info: Record<string, ServerInfo> = Object.fromEntries(
    servers.map((s) => [s.id, { name: s.name, status: s.status, owner: s.owner.name ?? maskEmailForStaff(s.owner.email, perms) }]),
  );
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-white">Ports &amp; server map</h1>
        <p className="text-sm text-zinc-400">Every bound port across the website database, Crafty Controller and Docker. Customer servers live in the pool; everything below it belongs to your own network.</p>
      </div>
      <PortMap initial={initial} info={info} isAdmin={user.role === "ADMIN"} />
    </div>
  );
}

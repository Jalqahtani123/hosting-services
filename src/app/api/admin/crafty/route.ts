import { NextResponse } from "next/server";
import { getSessionUser, isStaff } from "@/lib/session";
import { listCraftyServers } from "@/lib/crafty";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Live fleet feed for the Crafty monitor — ADMIN / STAFF only. */
export async function GET() {
  const user = await getSessionUser();
  if (!user || !isStaff(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [fleet, links] = await Promise.all([
    listCraftyServers(),
    prisma.server.findMany({ where: { craftyId: { not: null } }, select: { id: true, craftyId: true, staffOnly: true, monthlyPrice: true, owner: { select: { email: true, name: true } } } }),
  ]);
  return NextResponse.json({
    ...fleet,
    links: Object.fromEntries(links.map((l) => [l.craftyId!, { serverId: l.id, staffOnly: l.staffOnly, monthlyPrice: l.monthlyPrice, owner: l.owner.name ?? l.owner.email }])),
  });
}

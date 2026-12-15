import { NextResponse } from "next/server";
import { ForbiddenError, requireAnyPermission } from "@/lib/rbac";
import { listCraftyServers } from "@/lib/crafty";
import { buildFleetFeed } from "@/lib/crafty-feed";

export const dynamic = "force-dynamic";

/** Live fleet feed for the Crafty monitor — staff with canViewCraftyMonitor (or ADMIN). */
export async function GET() {
  try {
    const { user, perms } = await requireAnyPermission("canViewCraftyMonitor");
    const fleet = await listCraftyServers();
    return NextResponse.json(await buildFleetFeed(fleet, perms, user.role === "ADMIN", user));
  } catch (err) {
    const status = err instanceof ForbiddenError ? 403 : 500;
    return NextResponse.json({ error: status === 403 ? "Forbidden" : err instanceof Error ? err.message : "Failed" }, { status });
  }
}

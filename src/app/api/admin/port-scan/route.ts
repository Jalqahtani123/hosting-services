import { NextResponse } from "next/server";
import { ForbiddenError, requireAnyPermission } from "@/lib/rbac";
import { scanPorts } from "@/lib/port-scan";

export const dynamic = "force-dynamic";

/** Multi-source port scan (database + Crafty + Docker) — staff with canViewPortScanner or ADMIN. */
export async function GET() {
  try {
    await requireAnyPermission("canViewPortScanner");
    return NextResponse.json(await scanPorts(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const forbidden = err instanceof ForbiddenError;
    return NextResponse.json({ error: forbidden ? "Forbidden" : err instanceof Error ? err.message : "Scan failed" }, { status: forbidden ? 403 : 500 });
  }
}

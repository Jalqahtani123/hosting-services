import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { parseHistoryRange } from "@/lib/graph-math";
import { clearTelemetryHistory, getHistory } from "@/lib/telemetry-history";

export const dynamic = "force-dynamic";

/**
 * Recent CPU / RAM / disk / TPS history (5m, 1h or 24h), downsampled to at most 240 points. It is kept in the panel's
 * memory only: it starts at the last panel restart and is shared by everyone who can open this server. Same access
 * rule as the live telemetry route.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const access = await getServerAccess(id, user);
  if (!access) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const range = parseHistoryRange(new URL(req.url).searchParams.get("range") ?? "5m");
  if (!range) return NextResponse.json({ error: "range must be 5m, 1h or 24h" }, { status: 400 });
  if (access.server.status === "TERMINATED" || access.server.status === "ARCHIVED") clearTelemetryHistory(id);
  return NextResponse.json(getHistory(id, range), { headers: { "Cache-Control": "no-store" } });
}

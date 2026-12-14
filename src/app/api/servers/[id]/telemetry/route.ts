import { NextResponse } from "next/server";
import { serverTelemetry } from "@/lib/servers";
import { getSessionUser } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { errorJson } from "../guard";

export const dynamic = "force-dynamic";

/**
 * Live status & resource usage. Read-only and harmless, so anyone with access to the server may see it —
 * including owners of suspended / grace-period servers (their panel still shows "Suspended" and the countdown).
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const access = await getServerAccess(id, user);
  if (!access) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    return NextResponse.json(await serverTelemetry(id));
  } catch (err) {
    return errorJson(err, 502);
  }
}

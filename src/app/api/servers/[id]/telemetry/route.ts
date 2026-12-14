import { NextResponse } from "next/server";
import { serverTelemetry } from "@/lib/servers";
import { guard, errorJson } from "../guard";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "console");
  if ("error" in g) {
    // power-only sub-users still see status
    const p = await guard(id, "power");
    if ("error" in p) return g.error;
  }
  try {
    return NextResponse.json(await serverTelemetry(id));
  } catch (err) {
    return errorJson(err, 502);
  }
}

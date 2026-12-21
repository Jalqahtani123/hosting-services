import { NextResponse } from "next/server";
import { getPublicStatus } from "@/lib/status-feed";

export const dynamic = "force-dynamic";

/** Public, unauthenticated feed of servers that opted in to the status page. See src/lib/status-public.ts for what is exposed. */
export async function GET() {
  try {
    const payload = await getPublicStatus();
    return NextResponse.json(payload, { headers: { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=20" } });
  } catch (err) {
    console.error("[status] feed failed", err);
    return NextResponse.json({ error: "Status is temporarily unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

import { NextResponse } from "next/server";
import { runLifecycle } from "@/lib/lifecycle";

export const dynamic = "force-dynamic";

/**
 * Billing lifecycle: renew / enter 5-day grace / send reminders / delete expired servers and free their spot.
 * Runs every 30 s in-process anyway; this endpoint lets an external cron (ZimaOS, Cloudflare) trigger it.
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://panel.example.com/api/cron/lifecycle
 */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runLifecycle();
  return NextResponse.json({ ok: true, ...result, at: new Date().toISOString() });
}

export const GET = handle;
export const POST = handle;

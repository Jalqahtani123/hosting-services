import { NextResponse } from "next/server";
import { runSchedulerTick } from "@/lib/scheduler";

export const dynamic = "force-dynamic";

/** Optional external trigger (e.g. ZimaOS cron) — the scheduler also runs in-process every 30 s. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await runSchedulerTick();
  return NextResponse.json({ ok: true });
}

import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getCapacity } from "@/lib/capacity";
import { qatarDay } from "@/lib/uptime";
import { PingTester } from "@/components/status/ping-tester";
import { getLocale, t } from "@/lib/i18n";
import Link from "next/link";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Status" };

const DAY = 86_400_000;

function barColor(pct: number | null) {
  if (pct === null) return "bg-zinc-700/60";
  if (pct >= 99.5) return "bg-emerald-500";
  if (pct >= 95) return "bg-amber-400";
  return "bg-red-500";
}

export default async function StatusPage() {
  const lang = await getLocale();
  const today = qatarDay(new Date());
  const from = new Date(today.getTime() - 29 * DAY);
  const [nodes, days, cap, running, total] = await Promise.all([
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.uptimeDay.findMany({ where: { day: { gte: from } } }),
    getCapacity(),
    prisma.server.count({ where: { status: "RUNNING" } }),
    prisma.server.count({ where: { status: { not: "TERMINATED" }, staffOnly: false } }),
  ]);
  const allOk = nodes.every((n) => n.status === "ONLINE");
  const spots = cap.spots;
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <div className={cn("rounded-2xl border p-6", allOk ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10")}>
        <div className="flex items-center gap-3">
          <span className={cn("h-3 w-3 animate-pulse rounded-full", allOk ? "bg-emerald-400" : "bg-amber-400")} />
          <h1 className="text-2xl font-black text-white">{allOk ? t(lang, "status.allOk") : t(lang, "status.partial")}</h1>
        </div>
        <p className="mt-2 text-sm text-zinc-300">{t(lang, "status.running", { running, total })}</p>
      </div>

      <div className="card card-pad flex flex-wrap items-center justify-between gap-3" data-testid="status-spots">
        <div>
          <div className="text-xs uppercase tracking-wide text-zinc-400">{t(lang, "status.spots")}</div>
          <div className={cn("text-xl font-bold", spots.remaining ? "text-brand" : "text-red-300")}>
            {spots.remaining
              ? t(lang, "status.spotsOpen", { open: spots.remaining, max: spots.max })
              : t(lang, "status.spotsFull", { used: spots.used, max: spots.max })}
          </div>
        </div>
        <Link href={spots.remaining ? "/order" : "/#configurator"} className="btn-primary">{spots.remaining ? t(lang, "nav.order") : t(lang, "waitlist.join")}</Link>
      </div>

      <div className="card card-pad space-y-6">
        <h2 className="text-lg font-bold text-white">{t(lang, "status.uptime")}</h2>
        {nodes.map((n) => {
          const bars = Array.from({ length: 30 }, (_, i) => {
            const d = new Date(from.getTime() + i * DAY);
            const row = days.find((x) => x.nodeId === n.id && x.day.getTime() === d.getTime());
            return { day: d, pct: row && row.totalMinutes ? (row.upMinutes / row.totalMinutes) * 100 : null };
          });
          const withData = days.filter((x) => x.nodeId === n.id);
          const up = withData.reduce((a, x) => a + x.upMinutes, 0);
          const tot = withData.reduce((a, x) => a + x.totalMinutes, 0);
          return (
            <div key={n.id} data-testid="status-node">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-white">{n.flag} {n.name} <span className="text-sm font-normal text-zinc-400">· {n.region}</span></div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="tabular-nums text-zinc-300">{tot ? `${((up / tot) * 100).toFixed(2)}%` : "—"} {t(lang, "status.last30")}</span>
                  <span className={cn("badge border", n.status === "ONLINE" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : n.status === "MAINTENANCE" ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-red-500/30 bg-red-500/10 text-red-300")}>
                    {t(lang, `node.${n.status}`)}
                  </span>
                </div>
              </div>
              <div className="flex h-9 gap-[3px]" role="img" aria-label={`${n.name} uptime, last 30 days`}>
                {bars.map((b) => (
                  <div key={b.day.toISOString()} className={cn("flex-1 rounded-sm", barColor(b.pct))} title={`${b.day.toISOString().slice(0, 10)}: ${b.pct === null ? "no data" : `${b.pct.toFixed(2)}% up`}`} />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-zinc-500"><span>{t(lang, "status.30ago")}</span><span>{t(lang, "status.today")}</span></div>
            </div>
          );
        })}
      </div>

      <PingTester
        labels={{
          title: t(lang, "ping.title"),
          run: t(lang, "ping.run"),
          again: t(lang, "ping.again"),
          median: t(lang, "ping.median"),
          best: t(lang, "ping.best"),
          note: t(lang, "ping.note"),
        }}
      />
    </div>
  );
}

import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getCapacity } from "@/lib/capacity";
import { qatarDay } from "@/lib/uptime";
import { PingTester } from "@/components/status/ping-tester";
import { getLocale, t } from "@/lib/i18n";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { UptimeBars } from "@/components/status/uptime-bars";
import { uptimeTip } from "@/lib/uptime-tooltip";
import { getPublicStatus } from "@/lib/status-feed";
import { PublicServers } from "@/components/status/public-servers";
import { spotsStatusLine } from "@/components/storefront/capacity-badge";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "nav.status") };
}

const DAY = 86_400_000;

function barColor(pct: number | null) {
  if (pct === null) return "bg-white/10";
  if (pct >= 99.5) return "bg-emerald-500";
  if (pct >= 95) return "bg-amber-400";
  return "bg-red-500";
}

export default async function StatusPage() {
  const lang = await getLocale();
  const today = qatarDay(new Date());
  const from = new Date(today.getTime() - 29 * DAY);
  const [nodes, days, cap, running, total, publicServers] = await Promise.all([
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.uptimeDay.findMany({ where: { day: { gte: from } } }),
    getCapacity(),
    prisma.server.count({ where: { status: "RUNNING" } }),
    prisma.server.count({ where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, staffOnly: false } }),
    getPublicStatus().catch(() => ({ servers: [], updatedAt: new Date().toISOString() })),
  ]);
  const allOk = nodes.every((n) => n.status === "ONLINE");
  const spots = cap.spots;
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <div>
        <div className="flex items-center gap-3">
          <span className={allOk ? "dot-live" : "inline-block h-1.5 w-1.5 rounded-full bg-ember"} />
          <h1 className="display text-xl sm:text-2xl">{allOk ? t(lang, "status.allOk") : t(lang, "status.partial")}</h1>
        </div>
        <p className="num mt-2 text-sm text-white/58">{t(lang, "status.running", { running, total })}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-white/[0.08] py-4" data-testid="status-spots">
        <div>
          <div className="eyebrow">{t(lang, "status.spots")}</div>
          <div className={cn("num text-xl font-semibold", spots.remaining ? "text-white" : "text-red-300")}>
            {spotsStatusLine(spots, lang)}
          </div>
        </div>
        <Link href={spots.remaining ? "/plans" : "/configure"} className="btn-primary min-h-11">{spots.remaining ? t(lang, "nav.order") : t(lang, "waitlist.join")}</Link>
      </div>

      <PublicServers initial={publicServers} lang={lang} />

      <div className="space-y-6">
        <h2 className="text-lg font-medium tracking-tight text-white">{t(lang, "status.uptime")}</h2>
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
                <div className="font-medium text-white">{n.flag} {n.name} <span className="text-sm font-normal text-zinc-400">· {n.region}</span></div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="tabular-nums text-zinc-300">{tot ? `${((up / tot) * 100).toFixed(2)}%` : "-"} {t(lang, "status.last30")}</span>
                  <span className={cn("badge border", n.status === "ONLINE" ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" : n.status === "MAINTENANCE" ? "border-amber-500/25 bg-amber-500/10 text-amber-300" : "border-red-500/25 bg-red-500/10 text-red-300")}>
                    {t(lang, `node.${n.status}`)}
                  </span>
                </div>
              </div>
              <UptimeBars
                label={t(lang, "status.uptimeAria", { name: n.name })}
                bars={bars.map((b) => ({ key: b.day.toISOString(), color: barColor(b.pct), ...uptimeTip(b.day, b.pct, lang) }))}
              />
              <div className="mt-1 flex justify-between text-[11px] text-zinc-400"><span>{t(lang, "status.30ago")}</span><span>{t(lang, "status.today")}</span></div>
            </div>
          );
        })}
      </div>

      <PingTester
        lang={lang}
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

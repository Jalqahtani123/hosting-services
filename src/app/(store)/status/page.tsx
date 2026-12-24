import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getCapacity } from "@/lib/capacity";
import { qatarDay } from "@/lib/uptime";
import { PingTester } from "@/components/status/ping-tester";
import { getLocale, t } from "@/lib/i18n";
import { localizeRegion } from "@/lib/i18n-dict";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { UptimeBars } from "@/components/status/uptime-bars";
import { uptimeTip } from "@/lib/uptime-tooltip";
import { sampledDays, summarizeUptime, UPTIME_MAX_DAYS } from "@/lib/uptime-summary";
import { getPublicStatus } from "@/lib/status-feed";
import { PublicServers } from "@/components/status/public-servers";
import { spotsStatusLine } from "@/components/storefront/capacity-badge";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "nav.status") };
}

const DAY = 86_400_000;

function barColor(pct: number | null) {
  if (pct === null) return "bg-text-primary/10";
  if (pct >= 99.5) return "bg-status-online";
  if (pct >= 95) return "bg-status-pending";
  return "bg-status-offline";
}

export default async function StatusPage() {
  const lang = await getLocale();
  const today = qatarDay(new Date());
  const from = new Date(today.getTime() - 29 * DAY);
  const [nodes, days, cap, running, total, publicServers] = await Promise.all([
    prisma.node.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] }),
    prisma.uptimeDay.findMany({ where: { day: { gte: from } } }),
    getCapacity(),
    prisma.server.count({ where: { status: "RUNNING", staffOnly: false } }),
    prisma.server.count({ where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, staffOnly: false } }),
    getPublicStatus().catch(() => ({ servers: [], updatedAt: new Date().toISOString() })),
  ]);
  // Node health only; the customer-server count below is a separate line and never feeds this headline.
  const allOk = nodes.length > 0 && nodes.every((n) => n.status === "ONLINE");
  const spots = cap.spots;
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <div>
        <div className="flex items-center gap-3">
          <span className={allOk ? "dot-live" : "inline-block h-1.5 w-1.5 rounded-full bg-status-pending"} />
          <h1 className="display text-xl sm:text-2xl">{nodes.length === 0 ? t(lang, "status.noNodes") : allOk ? t(lang, "status.allOk") : t(lang, "status.partial")}</h1>
        </div>
        <p className="num mt-2 text-sm text-text-secondary" data-testid="status-running">{t(lang, "status.running", { running, total })}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-text-primary/[0.08] py-4" data-testid="status-spots">
        <div>
          <div className="eyebrow">{t(lang, "status.spots")}</div>
          <div className={cn("num text-xl font-semibold", spots.remaining ? "text-text-primary" : "text-status-offline")}>
            {spotsStatusLine(spots, lang)}
          </div>
        </div>
        <Link href={spots.remaining ? "/plans" : "/configure"} className="btn-primary min-h-11">{spots.remaining ? t(lang, "nav.order") : t(lang, "waitlist.join")}</Link>
      </div>

      <PublicServers initial={publicServers} lang={lang} />

      <div className="space-y-6">
        <h2 className="text-lg font-medium tracking-tight text-text-primary">{t(lang, "status.uptime")}</h2>
        {nodes.map((n, i) => {
          // Public label from safe fields only (flag + region + position): the internal node name is never rendered here.
          const nodeLabel = `${n.flag} ${localizeRegion(lang, n.region)} · ${t(lang, "status.node", { n: i + 1 })}`;
          const bars = Array.from({ length: 30 }, (_, k) => {
            const d = new Date(from.getTime() + k * DAY);
            const row = days.find((x) => x.nodeId === n.id && x.day.getTime() === d.getTime());
            return { day: d, pct: row && row.totalMinutes ? (row.upMinutes / row.totalMinutes) * 100 : null };
          });
          const withData = days.filter((x) => x.nodeId === n.id);
          const summary = summarizeUptime(withData, today);
          return (
            <div key={n.id} data-testid="status-node">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium text-text-primary"><bdi dir="auto">{nodeLabel}</bdi></div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="tabular-nums text-text-secondary">{summary ? t(lang, "status.uptimePct", { pct: summary.pct.toFixed(1), days: summary.days }) : t(lang, "status.collecting", { n: sampledDays(withData), max: UPTIME_MAX_DAYS })}</span>
                  <span className={cn("badge border", n.status === "ONLINE" ? "border-status-online/25 bg-status-online/10 text-status-online" : n.status === "MAINTENANCE" ? "border-status-pending/25 bg-status-pending/10 text-status-pending" : "border-status-offline/25 bg-status-offline/10 text-status-offline")}>
                    {t(lang, `node.${n.status}`)}
                  </span>
                </div>
              </div>
              <UptimeBars
                label={t(lang, "status.uptimeAria", { name: nodeLabel })}
                bars={bars.map((b) => ({ key: b.day.toISOString(), color: barColor(b.pct), ...uptimeTip(b.day, b.pct, lang) }))}
              />
              <div className="mt-1 flex justify-between text-[11px] text-text-secondary"><span>{t(lang, "status.30ago")}</span><span>{t(lang, "status.today")}</span></div>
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

"use client";

import { useEffect, useState } from "react";
import { History, Loader2, ShieldCheck } from "lucide-react";
import { getActivity, type ActivityRow } from "@/actions/advanced";
import { dateTime } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { PanelCard, ToolHeader } from "./tool-header";

/** Actions that have a translated label (the rest show their raw id). */
const KNOWN = new Set([
  "power.start",
  "power.stop",
  "power.restart",
  "power.kill",
  "console.command",
  "gamerule.set",
  "server.rename",
  "server.subdomain",
  "file.write",
  "file.delete",
  "file.rename",
  "file.upload",
  "file.mkdir",
  "files.import_url",
  "properties.save",
  "startup.save",
  "backup.create",
  "backup.restore",
  "backup.delete",
  "schedule.save",
  "schedule.delete",
  "subuser.save",
  "subuser.remove",
  "sftp.login",
  "sftp.password_reset",
  "preset.apply",
  "plugins.update",
  "player.action",
  "profiler.spark",
  "billing.plan_change",
  "billing.renew",
  "billing.autorenew",
]);

export function ActivityFeedTool({ serverId }: { serverId: string }) {
  const { t, lang } = useT();
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void getActivity(serverId).then((r) => {
      if (r.ok) {
        setRows(r.data ?? []);
        setMore((r.data?.length ?? 0) === 50);
      } else setError(r.error);
    });
  }, [serverId]);
  const loadMore = async () => {
    if (!rows?.length) return;
    setLoading(true);
    const r = await getActivity(serverId, rows[rows.length - 1].createdAt);
    setLoading(false);
    if (r.ok) {
      setRows([...rows, ...(r.data ?? [])]);
      setMore((r.data?.length ?? 0) === 50);
    }
  };
  return (
    <div className="space-y-5">
      <ToolHeader icon={<History className="h-5 w-5" />} title={t("panel.tool.activity")}>{t("panel.tools.activity.sub")}</ToolHeader>
      <PanelCard>
        {error ? (
          <p className="text-sm text-status-pending">{localizeMessage(lang, error)}</p>
        ) : !rows ? (
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse motion-reduce:animate-none rounded-lg bg-bg-elevated" />)}</div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-text-secondary">{t("panel.tools.activity.empty")}</p>
        ) : (
          <ol className="divide-y divide-border-subtle" data-testid="activity-list">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 text-sm">
                <span className="w-40 shrink-0 text-xs text-text-secondary tabular-nums">{dateTime(r.createdAt, lang)}</span>
                <span className="font-medium text-text-primary">{r.who ?? t("panel.tools.activity.system")}</span>
                {r.staff && <span className="inline-flex items-center gap-1 rounded-full bg-bg-elevated px-2 text-[11px] text-accent-fg"><ShieldCheck className="h-3 w-3" /> {t("panel.tools.activity.staff")}</span>}
                <span className="text-text-secondary">{KNOWN.has(r.action) ? t(`panel.tools.activity.a.${r.action}`) : r.action}</span>
                {r.detail && <span dir="ltr" className="min-w-0 truncate font-mono text-xs text-text-secondary" title={r.detail}>{r.detail}</span>}
              </li>
            ))}
          </ol>
        )}
        {rows && more && (
          <button className="btn-ghost btn-sm mt-3" onClick={loadMore} disabled={loading}>{loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {t("panel.tools.activity.older")}</button>
        )}
      </PanelCard>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { History, Loader2, ShieldCheck } from "lucide-react";
import { getActivity, type ActivityRow } from "@/actions/advanced";
import { dateTime } from "@/lib/utils";
import { PanelCard, ToolHeader } from "./tool-header";

const LABELS: Record<string, string> = {
  "power.start": "Started the server",
  "power.stop": "Stopped the server",
  "power.restart": "Restarted the server",
  "power.kill": "Force-killed the server",
  "console.command": "Ran a console command",
  "server.rename": "Renamed the server",
  "server.subdomain": "Changed the subdomain",
  "file.write": "Edited a file",
  "file.delete": "Deleted files",
  "file.rename": "Moved / renamed",
  "file.upload": "Uploaded files",
  "file.mkdir": "Created a folder",
  "files.import_url": "Imported from URL",
  "properties.save": "Changed server settings",
  "startup.save": "Changed startup settings",
  "backup.create": "Created a backup",
  "backup.restore": "Restored a backup",
  "backup.delete": "Deleted a backup",
  "schedule.save": "Saved a schedule",
  "schedule.delete": "Deleted a schedule",
  "subuser.save": "Changed sub-user access",
  "subuser.remove": "Removed a sub-user",
  "sftp.login": "Logged in over SFTP",
  "sftp.password_reset": "Reset the SFTP password",
  "preset.apply": "Installed a preset",
  "plugins.update": "Updated plugins / mods",
  "player.action": "Managed a player",
  "profiler.spark": "Ran the spark profiler",
  "billing.plan_change": "Changed plan resources",
  "billing.renew": "Renewed the server",
  "billing.autorenew": "Changed auto-renew",
};

export function ActivityFeedTool({ serverId }: { serverId: string }) {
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
      <ToolHeader icon={<History className="h-5 w-5" />} title="Activity">Who did what, and when, every action by you, your sub-users and our support team on this server.</ToolHeader>
      <PanelCard>
        {error ? (
          <p className="text-sm text-status-pending">{error}</p>
        ) : !rows ? (
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse motion-reduce:animate-none rounded-lg bg-bg-elevated" />)}</div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-text-secondary">No activity recorded yet.</p>
        ) : (
          <ol className="divide-y divide-border-subtle" data-testid="activity-list">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 text-sm">
                <span className="w-40 shrink-0 text-xs text-text-secondary tabular-nums">{dateTime(r.createdAt)}</span>
                <span className="font-medium text-text-primary">{r.who ?? "System"}</span>
                {r.staff && <span className="inline-flex items-center gap-1 rounded-full bg-bg-elevated px-2 text-[11px] text-accent-primary"><ShieldCheck className="h-3 w-3" /> staff</span>}
                <span className="text-text-secondary">{LABELS[r.action] ?? r.action}</span>
                {r.detail && <span className="min-w-0 truncate font-mono text-xs text-text-secondary" title={r.detail}>{r.detail}</span>}
              </li>
            ))}
          </ol>
        )}
        {rows && more && (
          <button className="btn-ghost btn-sm mt-3" onClick={loadMore} disabled={loading}>{loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Load older</button>
        )}
      </PanelCard>
    </div>
  );
}

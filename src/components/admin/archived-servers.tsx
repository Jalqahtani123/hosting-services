"use client";

import { useState } from "react";
import { Archive, Download, RotateCcw, Trash2 } from "lucide-react";
import { Field, Modal, Toggle } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAction } from "@/components/ui/use-action";
import { purgeArchivedServerAction, restoreArchivedServerAction } from "@/actions/admin/archive";
import { shortDate } from "@/lib/utils";

export type ArchivedRow = {
  id: string; name: string; slug: string | null; ownerLabel: string; software: string; version: string; ramGb: number;
  archivedAt: string | null; archivedSubdomain: string | null; hasFolder: boolean; billingState: string; expiresAt: string | null;
};

/** ADMIN only: archived servers with Download ZIP, Restore and Purge Permanently. */
export function ArchivedServers({ rows }: { rows: ArchivedRow[] }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [restoring, setRestoring] = useState<ArchivedRow | null>(null);
  const [start, setStart] = useState(false);
  const [billing, setBilling] = useState<"KEEP" | "ACTIVE">("KEEP");

  if (rows.length === 0) {
    return (
      <div className="card card-pad flex flex-col items-center gap-2 py-12 text-center" data-testid="archived-empty">
        <Archive className="h-8 w-8 text-text-muted" />
        <p className="text-base font-semibold text-text-primary">No archived servers</p>
        <p className="max-w-md text-sm text-text-secondary">Servers you archive keep their data folder and name reserved here until you restore or purge them.</p>
      </div>
    );
  }

  return (
    <>
      <div className="card table-scroll table-scroll-sticky" data-testid="archived-list">
        <table className="data-table">
          <thead><tr><th>Server</th><th>Owner</th><th>Archived</th><th>Folder</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} data-testid={`archived-row-${s.id}`}>
                <td>
                  <div className="font-medium text-text-primary">{s.name}</div>
                  <div className="text-xs text-text-secondary">{s.ramGb} GB · {s.software} {s.version}</div>
                </td>
                <td className="text-sm text-text-secondary">{s.ownerLabel}</td>
                <td className="text-sm text-text-secondary tabular-nums">{s.archivedAt ? shortDate(s.archivedAt) : "-"}</td>
                <td className="font-mono text-xs text-text-secondary">{s.hasFolder ? (s.slug ? `customer_${s.slug}` : "legacy folder") : "no folder"}</td>
                <td>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {s.hasFolder && <a className="btn-ghost btn-sm" href={`/api/admin/servers/${s.id}/download`} data-testid={`archived-download-${s.id}`}><Download className="h-3.5 w-3.5" /> ZIP</a>}
                    <button className="btn-ghost btn-sm text-text-primary" data-testid={`archived-restore-${s.id}`} onClick={() => { setStart(false); setBilling("KEEP"); setRestoring(s); }}><RotateCcw className="h-3.5 w-3.5" /> Restore</button>
                    <button
                      className="btn-ghost btn-sm text-status-offline"
                      data-testid={`archived-purge-${s.id}`}
                      disabled={pending}
                      onClick={async () => {
                        if (await confirm({ title: `Purge ${s.name} permanently?`, body: "The archived folder and the server record are deleted for good. This cannot be undone.", confirmLabel: "Purge permanently", typed: s.name })) {
                          void run(() => purgeArchivedServerAction(s.id, s.name));
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Purge
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={!!restoring} onClose={() => setRestoring(null)} title={`Restore ${restoring?.name ?? ""}`}>
        {restoring && (
          <div className="space-y-4" data-testid="restore-dialog">
            <p className="text-sm text-text-secondary">The folder moves back to its permanent name, a fresh port is allocated, the container is recreated and DNS is re-synced.</p>
            <Toggle checked={start} onChange={setStart} label="Start the server after restoring" />
            <Field label="Billing state" hint={restoring.expiresAt && new Date(restoring.expiresAt).getTime() <= Date.now() ? "The paid term already expired, keeping the previous state puts it in grace period." : undefined}>
              <select className="input" value={billing} onChange={(e) => setBilling(e.target.value as "KEEP" | "ACTIVE")} data-testid="restore-billing">
                <option value="KEEP">Keep previous billing state ({restoring.billingState.toLowerCase().replace("_", " ")})</option>
                <option value="ACTIVE">Mark as active / paid</option>
              </select>
            </Field>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setRestoring(null)}>Cancel</button>
              <button
                className="btn-primary"
                disabled={pending}
                data-testid="restore-confirm"
                onClick={async () => {
                  const r = await run(() => restoreArchivedServerAction(restoring.id, { start, billing }));
                  if (r.ok) setRestoring(null);
                }}
              >
                Restore server
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

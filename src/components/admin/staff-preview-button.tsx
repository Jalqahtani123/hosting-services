"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import { listServerAccessOptions, type ServerAccessOption } from "@/actions/admin/users";
import { Modal } from "@/components/ui/primitives";
import type { StaffPermissionSet } from "@/lib/rbac-types";
import type { StaffServerAccess } from "@/lib/staff-server-access";
import { describeStaffAccess } from "@/lib/staff-preview";

/** Read-only "Preview as Staff": describes the access, never switches sessions or impersonates anyone. */
export function StaffPreviewButton({ perms, access }: { perms: StaffPermissionSet; access: StaffServerAccess }) {
  const [open, setOpen] = useState(false);
  const [servers, setServers] = useState<ServerAccessOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setOpen(true);
    setError(null);
    const r = await listServerAccessOptions();
    if (r.ok && r.data) setServers(r.data);
    else setError(r.ok ? "Could not load servers" : r.error);
  }

  const preview = servers ? describeStaffAccess(perms, access, servers) : null;
  return (
    <>
      <button type="button" className="btn-ghost min-h-11" onClick={() => void show()} data-testid="staff-preview-open"><Eye className="h-4 w-4" /> Preview as Staff</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Preview as Staff (read-only)" wide>
        <div className="space-y-4 text-sm" data-testid="staff-preview">
          <p className="text-xs text-zinc-500">This only describes the access above, including unsaved edits. You stay signed in as yourself.</p>
          {error && <p className="text-red-400">{error}</p>}
          {!preview && !error && <p className="text-zinc-500">Loading…</p>}
          {preview && (
            <>
              <section className="space-y-1">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Tabs and tools they see</h3>
                {preview.tabs.length ? <div className="flex flex-wrap gap-1.5">{preview.tabs.map((t) => <span key={t} className="badge border border-line bg-white/5 text-zinc-200">{t}</span>)}</div> : <p className="text-zinc-400">Nothing yet.</p>}
                {preview.allowedTools.map((g) => <p key={g.group} className="text-xs text-zinc-400"><b className="text-zinc-300">{g.group}:</b> {g.labels.join(", ")}</p>)}
              </section>
              <section className="space-y-1" data-testid="staff-preview-servers">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Approved servers ({preview.summary})</h3>
                {!perms.canViewAllServers && <p className="text-xs text-amber-300">The Servers board permission is off, so they see no servers.</p>}
                {preview.servers.length === 0 ? <p className="text-zinc-400">No servers.</p> : (
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {preview.servers.map((s) => <li key={s.id} className="min-w-0 truncate rounded-lg border border-line px-2.5 py-1.5"><span className="text-zinc-100">{s.name}</span> <span className="text-xs text-zinc-500">{s.owner} · {s.software}</span></li>)}
                  </ul>
                )}
              </section>
              <section className="space-y-1" data-testid="staff-preview-masked">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What is masked</h3>
                <p className="text-zinc-300">Email: <span className="font-mono">{preview.masked.email}</span></p>
                <p className="text-zinc-300">Wallet: {preview.masked.wallet}</p>
                <p className="text-zinc-300">Server IP: <span className="font-mono">{preview.masked.ip}</span></p>
              </section>
              <section className="space-y-1" data-testid="staff-preview-denied">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What they can never do</h3>
                <ul className="list-disc space-y-0.5 pl-5 text-zinc-300">{preview.neverAllowed.map((n) => <li key={n}>{n}</li>)}</ul>
                {preview.deniedTools.length > 0 && <p className="pt-1 text-xs text-zinc-500"><b>Switched off:</b> {preview.deniedTools.join(", ")}</p>}
              </section>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}

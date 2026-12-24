"use client";

import { useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/primitives";
import { removeSubUser, saveSubUser } from "@/actions/server";
import type { CtrlSubUser } from "./types";

const PERMS = [
  { key: "canConsole", label: "Console" },
  { key: "canFiles", label: "Files" },
  { key: "canPower", label: "Power" },
  { key: "canBackups", label: "Backups" },
  { key: "canSettings", label: "Settings" },
] as const;

type PermState = Record<(typeof PERMS)[number]["key"], boolean>;

export function SubUsersPanel({ serverId, subUsers }: { serverId: string; subUsers: CtrlSubUser[] }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [email, setEmail] = useState("");
  const [perms, setPerms] = useState<PermState>({ canConsole: true, canFiles: false, canPower: true, canBackups: false, canSettings: false });
  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <form
        className="card card-pad space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => saveSubUser(serverId, { email, ...perms }));
          if (r.ok) setEmail("");
        }}
      >
        <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><UserPlus className="h-5 w-5 text-accent-primary" /> Invite co-owner / staff</h3>
        <label className="block"><span className="label">Email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="friend@example.com" /></label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PERMS.map((p) => (
            <label key={p.key} className="flex items-center gap-2 rounded-lg border border-border-subtle px-3 py-2 text-sm">
              <input type="checkbox" checked={perms[p.key]} onChange={(e) => setPerms({ ...perms, [p.key]: e.target.checked })} className="accent-accent-primary" />
              {p.label}
            </label>
          ))}
        </div>
        <button className="btn-primary w-full" disabled={pending}>Grant access</button>
        <p className="text-xs text-text-secondary">If they don&apos;t have an account yet, access activates as soon as they register with this email.</p>
      </form>
      <div className="card card-pad">
        <h3 className="mb-4 text-lg font-semibold text-text-primary">People with access</h3>
        {subUsers.length === 0 ? (
          <EmptyState title="Only you have access">Invite teammates to help manage this server.</EmptyState>
        ) : (
          <table className="data-table">
            <thead><tr><th>User</th>{PERMS.map((p) => <th key={p.key} className="text-center">{p.label}</th>)}<th /></tr></thead>
            <tbody>
              {subUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="text-text-primary">{u.email}</div>
                    <div className="text-xs text-text-secondary">{u.linked ? "Registered" : "Invite pending"}</div>
                  </td>
                  {PERMS.map((p) => (
                    <td key={p.key} className="text-center">
                      <input
                        type="checkbox"
                        className="accent-accent-primary"
                        checked={u[p.key]}
                        onChange={(e) => run(() => saveSubUser(serverId, { email: u.email, canConsole: u.canConsole, canFiles: u.canFiles, canPower: u.canPower, canBackups: u.canBackups, canSettings: u.canSettings, [p.key]: e.target.checked }), { success: "Permissions updated" })}
                        aria-label={`${p.label} for ${u.email}`}
                      />
                    </td>
                  ))}
                  <td className="text-end">
                    <button className="btn-ghost btn-sm hover:!text-status-offline" onClick={async () => (await confirm({ title: `Remove ${u.email}?`, body: "They immediately lose access to this server panel.", confirmLabel: "Remove access" })) && run(() => removeSubUser(serverId, u.id))} aria-label={`Remove ${u.email}`} title="Remove access"><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

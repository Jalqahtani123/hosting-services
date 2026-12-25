"use client";

import { useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/primitives";
import { removeSubUser, saveSubUser } from "@/actions/server";
import { useT } from "@/components/i18n-provider";
import type { CtrlSubUser } from "./types";

const PERMS = ["canConsole", "canFiles", "canPower", "canBackups", "canSettings"] as const;

type PermState = Record<(typeof PERMS)[number], boolean>;

export function SubUsersPanel({ serverId, subUsers }: { serverId: string; subUsers: CtrlSubUser[] }) {
  const { t } = useT();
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
        <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><UserPlus className="h-5 w-5 text-accent-fg" /> {t("panel.tools.sub.invite")}</h3>
        <label className="block"><span className="label">{t("panel.tools.sub.email")}</span><input dir="ltr" className="input text-start" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="friend@example.com" /></label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PERMS.map((p) => (
            <label key={p} className="flex items-center gap-2 rounded-lg border border-border-subtle px-3 py-2 text-sm">
              <input type="checkbox" checked={perms[p]} onChange={(e) => setPerms({ ...perms, [p]: e.target.checked })} className="accent-accent-primary" />
              {t(`panel.tools.sub.perm.${p}`)}
            </label>
          ))}
        </div>
        <button className="btn-primary w-full" disabled={pending}>{t("panel.tools.sub.grant")}</button>
        <p className="text-xs text-text-secondary">{t("panel.tools.sub.noAccount")}</p>
      </form>
      <div className="card card-pad">
        <h3 className="mb-4 text-lg font-semibold text-text-primary">{t("panel.tools.sub.people")}</h3>
        {subUsers.length === 0 ? (
          <EmptyState title={t("panel.tools.sub.onlyYou")}>{t("panel.tools.sub.inviteTeam")}</EmptyState>
        ) : (
          <table className="data-table">
            <thead><tr><th>{t("panel.tools.sub.colUser")}</th>{PERMS.map((p) => <th key={p} className="text-center">{t(`panel.tools.sub.perm.${p}`)}</th>)}<th /></tr></thead>
            <tbody>
              {subUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div dir="ltr" className="text-start text-text-primary">{u.email}</div>
                    <div className="text-xs text-text-secondary">{u.linked ? t("panel.tools.sub.registered") : t("panel.tools.sub.pending")}</div>
                  </td>
                  {PERMS.map((p) => (
                    <td key={p} className="text-center">
                      <input
                        type="checkbox"
                        className="accent-accent-primary"
                        checked={u[p]}
                        onChange={(e) => run(() => saveSubUser(serverId, { email: u.email, canConsole: u.canConsole, canFiles: u.canFiles, canPower: u.canPower, canBackups: u.canBackups, canSettings: u.canSettings, [p]: e.target.checked }), { success: t("panel.tools.sub.updated") })}
                        aria-label={t("panel.tools.sub.permFor", { perm: t(`panel.tools.sub.perm.${p}`), email: u.email })}
                      />
                    </td>
                  ))}
                  <td className="text-end">
                    <button className="btn-ghost btn-sm hover:!text-status-offline" onClick={async () => (await confirm({ title: t("panel.tools.sub.removeTitle", { email: u.email }), body: t("panel.tools.sub.removeBody"), confirmLabel: t("panel.tools.sub.removeBtn") })) && run(() => removeSubUser(serverId, u.id))} aria-label={t("panel.tools.sub.removeAria", { email: u.email })} title={t("panel.tools.sub.removeBtn")}><Trash2 className="h-3.5 w-3.5" /></button>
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

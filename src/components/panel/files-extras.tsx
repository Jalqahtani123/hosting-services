"use client";

import { useEffect, useState } from "react";
import { ChevronDown, KeyRound, Link2, Loader2, Server as ServerIcon } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { CopyButton, Toggle } from "@/components/ui/primitives";
import { getSftpDetails, importFromUrl, resetSftpPassword, type SftpDetails } from "@/actions/files-extra";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";

/** SFTP connection card + "Import from direct URL", shown above the file manager. */
export function FilesExtras({ serverId, onImported }: { serverId: string; onImported: () => void }) {
  const { t, lang } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<SftpDetails | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [dir, setDir] = useState("/plugins");
  const [extract, setExtract] = useState(true);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (open && !details) void getSftpDetails(serverId).then((r) => r.ok && setDetails(r.data ?? null));
  }, [open, details, serverId]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-border-subtle bg-bg-surface">
        <button className="flex w-full items-center gap-3 p-4 text-start" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <ServerIcon className="h-5 w-5 text-accent-fg" />
          <span className="flex-1">
            <span className="block font-semibold text-text-primary">{t("panel.tools.fx.sftpTitle")}</span>
            <span className="text-xs text-text-secondary">{t("panel.tools.fx.sftpSub")}</span>
          </span>
          <ChevronDown className={cn("h-4 w-4 text-text-secondary transition", open && "rotate-180")} />
        </button>
        {open && (
          <div className="space-y-2 border-t border-border-subtle p-4 text-sm" data-testid="sftp-card">
            {!details ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-6 animate-pulse motion-reduce:animate-none rounded bg-bg-elevated" />)}</div>
            ) : details.mode === "unavailable" ? (
              <p className="text-text-secondary">{details.reason ? localizeMessage(lang, details.reason) : null}</p>
            ) : (
              <>
                <dl className="grid grid-cols-[90px_1fr] items-center gap-y-2">
                  <dt className="text-text-secondary">{t("panel.tools.fx.host")}</dt><dd><CopyButton className="font-mono" value={details.host} /></dd>
                  <dt className="text-text-secondary">{t("panel.tools.fx.port")}</dt><dd><CopyButton className="font-mono" value={String(details.port)} /></dd>
                  <dt className="text-text-secondary">{t("panel.tools.fx.username")}</dt><dd><CopyButton className="font-mono" value={details.username} /></dd>
                  <dt className="text-text-secondary">{t("panel.tools.fx.password")}</dt>
                  <dd>{password ? <CopyButton className="font-mono" value={password} /> : <span className="text-text-secondary">{details.mode === "pterodactyl" ? (details.reason ? localizeMessage(lang, details.reason) : null) : details.hasPassword ? t("panel.tools.fx.hidden") : t("panel.tools.fx.notSet")}</span>}</dd>
                </dl>
                {details.mode === "builtin" && (
                  <button
                    className="btn-ghost btn-sm"
                    disabled={pending}
                    onClick={async () => {
                      if (details.hasPassword && !(await confirm({ title: t("panel.tools.fx.newPwTitle"), body: t("panel.tools.fx.newPwBody"), confirmLabel: t("panel.tools.fx.newPwBtn") }))) return;
                      const r = await run(() => resetSftpPassword(serverId), { refresh: false });
                      if (r.ok && r.data) {
                        setPassword(r.data.password);
                        setDetails({ ...details, hasPassword: true });
                      }
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5" /> {details.hasPassword ? t("panel.tools.fx.reset") : t("panel.tools.fx.create")}
                  </button>
                )}
                {password && <p className="text-xs text-status-pending">{t("panel.tools.fx.copyNow")}</p>}
              </>
            )}
          </div>
        )}
      </div>
      <form
        className="space-y-2 rounded-2xl border border-border-subtle bg-bg-surface p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setImporting(true);
          const r = await run(() => importFromUrl(serverId, url, dir, extract), { refresh: false });
          setImporting(false);
          if (r.ok) {
            setUrl("");
            onImported();
          }
        }}
      >
        <div className="flex items-center gap-2 font-semibold text-text-primary"><Link2 className="h-4 w-4 text-accent-fg" /> {t("panel.tools.fx.importTitle")}</div>
        <p className="text-xs text-text-secondary">{t("panel.tools.fx.importBody")}</p>
        <input dir="ltr" className="input font-mono text-xs" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://cdn.modrinth.com/…/plugin.jar" aria-label={t("panel.tools.fx.urlAria")} required />
        <div className="flex flex-wrap items-center gap-3">
          <select className="input !w-auto !py-1.5 text-sm" value={dir} onChange={(e) => setDir(e.target.value)} aria-label={t("panel.tools.fx.folderAria")}>
            {["/plugins", "/mods", "/", "/config"].map((d) => <option key={d} value={d}>{d === "/" ? t("panel.tools.fx.root") : d}</option>)}
          </select>
          <Toggle checked={extract} onChange={setExtract} label={<span className="text-xs">{t("panel.tools.fx.extract")}</span>} />
          <button className="btn-primary btn-sm ms-auto" disabled={importing}>{importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {t("panel.tools.fx.import")}</button>
        </div>
      </form>
    </div>
  );
}

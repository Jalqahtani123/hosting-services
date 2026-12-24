"use client";

import { useEffect, useState } from "react";
import { ChevronDown, KeyRound, Link2, Loader2, Server as ServerIcon } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { CopyButton, Toggle } from "@/components/ui/primitives";
import { getSftpDetails, importFromUrl, resetSftpPassword, type SftpDetails } from "@/actions/files-extra";
import { cn } from "@/lib/utils";

/** SFTP connection card + "Import from direct URL", shown above the file manager. */
export function FilesExtras({ serverId, onImported }: { serverId: string; onImported: () => void }) {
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
          <ServerIcon className="h-5 w-5 text-accent-primary" />
          <span className="flex-1">
            <span className="block font-semibold text-text-primary">SFTP connection details</span>
            <span className="text-xs text-text-secondary">Use FileZilla or WinSCP for big uploads and bulk edits.</span>
          </span>
          <ChevronDown className={cn("h-4 w-4 text-text-secondary transition", open && "rotate-180")} />
        </button>
        {open && (
          <div className="space-y-2 border-t border-border-subtle p-4 text-sm" data-testid="sftp-card">
            {!details ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-6 animate-pulse motion-reduce:animate-none rounded bg-bg-elevated" />)}</div>
            ) : details.mode === "unavailable" ? (
              <p className="text-text-secondary">{details.reason}</p>
            ) : (
              <>
                <dl className="grid grid-cols-[90px_1fr] items-center gap-y-2">
                  <dt className="text-text-secondary">Host</dt><dd><CopyButton className="font-mono" value={details.host} /></dd>
                  <dt className="text-text-secondary">Port</dt><dd><CopyButton className="font-mono" value={String(details.port)} /></dd>
                  <dt className="text-text-secondary">Username</dt><dd><CopyButton className="font-mono" value={details.username} /></dd>
                  <dt className="text-text-secondary">Password</dt>
                  <dd>{password ? <CopyButton className="font-mono" value={password} /> : <span className="text-text-secondary">{details.mode === "pterodactyl" ? details.reason : details.hasPassword ? "•••••••• (hidden)" : "not set yet"}</span>}</dd>
                </dl>
                {details.mode === "builtin" && (
                  <button
                    className="btn-ghost btn-sm"
                    disabled={pending}
                    onClick={async () => {
                      if (details.hasPassword && !(await confirm({ title: "Create a new SFTP password?", body: "The old one stops working immediately.", confirmLabel: "Create new password" }))) return;
                      const r = await run(() => resetSftpPassword(serverId), { refresh: false });
                      if (r.ok && r.data) {
                        setPassword(r.data.password);
                        setDetails({ ...details, hasPassword: true });
                      }
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5" /> {details.hasPassword ? "Reset password" : "Create password"}
                  </button>
                )}
                {password && <p className="text-xs text-status-pending">Copy this password now, for security it won&apos;t be shown again.</p>}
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
        <div className="flex items-center gap-2 font-semibold text-text-primary"><Link2 className="h-4 w-4 text-accent-primary" /> Import from direct URL</div>
        <p className="text-xs text-text-secondary">Paste a public https:// link to a .jar (plugin / mod) or .zip (world / modpack) and we&apos;ll download it straight to your server.</p>
        <input className="input font-mono text-xs" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://cdn.modrinth.com/…/plugin.jar" aria-label="Download URL" required />
        <div className="flex flex-wrap items-center gap-3">
          <select className="input !w-auto !py-1.5 text-sm" value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Save into folder">
            {["/plugins", "/mods", "/", "/config"].map((d) => <option key={d} value={d}>{d === "/" ? "server root" : d}</option>)}
          </select>
          <Toggle checked={extract} onChange={setExtract} label={<span className="text-xs">Extract .zip</span>} />
          <button className="btn-primary btn-sm ms-auto" disabled={importing}>{importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Import</button>
        </div>
      </form>
    </div>
  );
}

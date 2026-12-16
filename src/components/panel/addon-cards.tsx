"use client";

import { useState } from "react";
import { Check, Download, Loader2, Package, Puzzle, Trash2 } from "lucide-react";
import { envBadge, formatDownloads, formatUpdated, type AddonProject } from "@/lib/addon-catalog";
import type { AddonVersion } from "@/lib/modrinth";
import { listAddonVersionsAction } from "@/actions/tools";

/** A rich project card: icon, title + author, compatibility and installed pills, two-line description, stats and the action footer. */
export function AddonCard({
  serverId, project, loader, mcVersion, installed, busy, onInstall, onUninstall, kind,
}: {
  serverId: string;
  project: AddonProject;
  loader: string;
  mcVersion: string;
  installed: boolean;
  busy: boolean;
  onInstall: (versionId?: string) => void;
  onUninstall: () => void;
  kind: "plugin" | "mod";
}) {
  const [versions, setVersions] = useState<AddonVersion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [versionId, setVersionId] = useState("");
  const updated = formatUpdated(project.updated);
  const env = envBadge(project.clientSide, project.serverSide);

  async function loadVersions() {
    if (versions || loading) return;
    setLoading(true);
    const r = await listAddonVersionsAction(serverId, project.slug);
    setLoading(false);
    setVersions(r.ok ? (r.data ?? []) : []);
  }

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-2xl border border-white/10 bg-black/20 p-4" data-testid="addon-card" data-slug={project.slug}>
      <div className="flex min-w-0 items-start gap-3">
        {project.icon ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={project.icon} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-xl bg-white/5 object-cover" />
        ) : (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300" data-testid="addon-icon-fallback">
            {kind === "mod" ? <Package className="h-6 w-6" /> : <Puzzle className="h-6 w-6" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h4 className="truncate font-semibold text-white">{project.title}</h4>
          {project.author && <div className="truncate text-xs text-slate-400">by {project.author}</div>}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span className="badge border border-indigo-400/30 bg-indigo-500/10 text-indigo-200" title="Built for this server's software and Minecraft version">{loader} · {mcVersion}</span>
            {env && (
              <span className={`badge border ${env.tone === "server" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200" : "border-sky-400/30 bg-sky-500/10 text-sky-200"}`} title={env.hint} data-testid="addon-env">{env.label}</span>
            )}
            {installed && <span className="badge bg-emerald-500/15 text-emerald-300" data-testid="addon-installed"><Check className="h-3 w-3" /> Installed</span>}
          </div>
        </div>
      </div>
      <p className="line-clamp-2 min-h-[2.5rem] text-sm text-slate-300">{project.description}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-slate-400" data-testid="addon-stats">
        <span className="inline-flex items-center gap-1" title={`${project.downloads.toLocaleString("en-US")} downloads`}><Download className="h-3.5 w-3.5" /> {formatDownloads(project.downloads)}</span>
        {updated && <span>Updated {updated}</span>}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {!installed && (
          <select
            className="input !w-auto min-w-0 max-w-full flex-1 !py-1.5 text-sm"
            aria-label={`Version of ${project.title}`}
            value={versionId}
            disabled={busy}
            onFocus={() => void loadVersions()}
            onMouseDown={() => void loadVersions()}
            onChange={(e) => setVersionId(e.target.value)}
          >
            <option value="">Latest for {mcVersion}</option>
            {loading && <option disabled>Loading versions…</option>}
            {versions?.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        )}
        {installed ? (
          <button className="btn-ghost btn-sm ml-auto text-red-300" disabled={busy} onClick={onUninstall} data-testid="addon-uninstall">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Uninstall
          </button>
        ) : (
          <button className="btn-primary btn-sm" disabled={busy} onClick={() => onInstall(versionId || undefined)} data-testid="addon-install">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Install
          </button>
        )}
      </div>
    </article>
  );
}

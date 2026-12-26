"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Download, Loader2, Package, Puzzle, Trash2, X } from "lucide-react";
import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { envBadge, formatDownloads, formatUpdated, type AddonProject } from "@/lib/addon-catalog";
import type { AddonVersion } from "@/lib/modrinth";
import { listAddonVersionsAction, toggleAddon } from "@/actions/tools";
import type { SourceProject } from "@/lib/addon-sources";
import { useT } from "@/components/i18n-provider";

/** A rich project card: icon, title + author, compatibility and installed pills, two-line description, stats and the action footer. */
export function AddonCard({
  serverId, project, loader, mcVersion, installed, busy, onInstall, onUninstall, kind, installedFile, onToggled, installLabel = "Install",
}: {
  serverId: string;
  project: AddonProject | SourceProject;
  loader: string;
  mcVersion: string;
  installed: boolean;
  busy: boolean;
  onInstall: (versionId?: string) => void;
  onUninstall?: () => void;
  kind: "plugin" | "mod";
  /** The installed jar, when there is one: shows the enable / disable (.jar / .jar.disabled) switch. */
  installedFile?: { path: string; enabled: boolean };
  onToggled?: () => void;
  installLabel?: string;
}) {
  const { t, lang } = useT();
  const source = "source" in project ? project.source : null;
  const projectType = "projectType" in project ? project.projectType : null;
  const versionsOk = source !== "curseforge" && projectType !== "modpack" && projectType !== "resourcepack";
  const [versions, setVersions] = useState<AddonVersion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [versionId, setVersionId] = useState("");
  const [preview, setPreview] = useState(false);
  const updated = formatUpdated(project.updated, lang);
  const env = envBadge(project.clientSide, project.serverSide);

  async function loadVersions() {
    if (versions || loading) return;
    setLoading(true);
    const r = await listAddonVersionsAction(serverId, project.slug);
    setLoading(false);
    setVersions(r.ok ? (r.data ?? []) : []);
  }

  return (
    <article className="glass-hover lift flex min-w-0 flex-col gap-3 rounded-2xl border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-4" data-testid="addon-card" data-slug={project.slug}>
      <div className="flex min-w-0 items-start gap-3">
        <AddonIcon src={project.icon} kind={kind} className="h-12 w-12 rounded-xl" />
        <div className="min-w-0 flex-1">
          <h4 className="truncate font-semibold text-text-primary" title={project.title}>
            <button type="button" className="max-w-full truncate text-start hover:underline" onClick={() => setPreview(true)} data-testid="addon-open-preview" aria-haspopup="dialog">{project.title}</button>
          </h4>
          {project.author && <div className="truncate text-xs text-text-secondary">{t("panel.addons.by")} <bdi>{project.author}</bdi></div>}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {source && (
              <span className="badge border border-border-subtle bg-bg-elevated text-text-primary" data-testid="addon-source">{source === "modrinth" ? "Modrinth" : "CurseForge"}</span>
            )}
            <span className="badge border border-border-subtle bg-bg-elevated text-accent-fg" title={t("panel.tools.addons.builtFor")}>{projectType === "resourcepack" ? `Minecraft ${mcVersion}` : `${loader} · ${mcVersion}`}</span>
            {env && (
              <span className={`badge border ${env.tone === "server" ? "border-accent-primary/30 bg-accent-muted text-accent-fg" : "border-border-strong bg-bg-elevated text-text-secondary"}`} title={env.hint} data-testid="addon-env">{env.label}</span>
            )}
            {installed && <span className="badge bg-accent-muted text-accent-fg" data-testid="addon-installed"><Check className="h-3 w-3" /> {t("panel.addons.installed")}</span>}
          </div>
        </div>
      </div>
      <p className="line-clamp-2 min-h-[2.5rem] text-sm text-text-secondary">{project.description}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-text-secondary" data-testid="addon-stats">
        <span className="inline-flex items-center gap-1" title={t("panel.addons.downloads", { n: project.downloads.toLocaleString("en-US") })}><Download className="h-3.5 w-3.5" /> {formatDownloads(project.downloads)}</span>
        {updated && <span>{t("panel.addons.updatedOn")} {updated}</span>}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {!installed && versionsOk && (
          <select
            className="input !w-auto min-w-0 max-w-full flex-1 !py-1.5 text-sm"
            aria-label={t("panel.tools.addons.versionOf", { title: project.title })}
            value={versionId}
            disabled={busy}
            onFocus={() => void loadVersions()}
            onMouseDown={() => void loadVersions()}
            onChange={(e) => setVersionId(e.target.value)}
          >
            <option value="">{t("panel.tools.addons.latestFor", { mcVersion })}</option>
            {loading && <option disabled>{t("panel.tools.addons.loadingVersions")}</option>}
            {versions?.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        )}
        {installed && installedFile && onToggled && (
          <span className="inline-flex items-center gap-2 text-xs text-text-secondary" title={installedFile.enabled ? ".jar (enabled)" : ".jar.disabled (turned off)"}>
            <OptimisticToggle checked={installedFile.enabled} ariaLabel={`Enable ${installedFile.path.split("/").pop()}`} refresh={false} action={(v) => toggleAddon(serverId, installedFile.path, v)} onDone={onToggled} />
            {installedFile.enabled ? "On" : "Off"}
          </span>
        )}
        {installed ? (
          <button className="btn-ghost btn-sm ms-auto text-status-offline" disabled={busy} onClick={onUninstall} data-testid="addon-uninstall">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} {t("panel.addons.uninstall")}
          </button>
        ) : (
          <button className="btn-sm ms-auto inline-flex items-center gap-1.5 rounded-lg bg-accent-primary px-3 font-semibold text-accent-text transition hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60" disabled={busy} onClick={() => onInstall(versionId || undefined)} data-testid="addon-install" title={projectType === "modpack" && !busy ? t("modpack.tip") : undefined}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} {busy && projectType === "modpack" ? t("modpack.installing") + "…" : installLabel}
          </button>
        )}
      </div>
      {busy && projectType === "modpack" && <p className="text-xs text-accent-fg" role="status" data-testid="modpack-busy">{t("modpack.busy")}</p>}
      {preview && (
        <AddonPreview
          project={project}
          kind={kind}
          loader={loader}
          mcVersion={mcVersion}
          installed={installed}
          busy={busy}
          onClose={() => setPreview(false)}
          onInstall={() => onInstall(versionId || undefined)}
          onUninstall={onUninstall}
          installLabel={installLabel}
        />
      )}
    </article>
  );
}

/** Project icon with a safe fallback: shown when the upstream omits an icon or the image fails to load. */
export function AddonIcon({ src, kind, className }: { src?: string | null; kind: "plugin" | "mod"; className: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} shrink-0 bg-bg-elevated object-cover`} />;
  }
  return (
    <span className={`${className} flex shrink-0 items-center justify-center bg-bg-elevated text-text-secondary`} data-testid="addon-icon-fallback">
      {kind === "mod" ? <Package className="h-1/2 w-1/2" /> : <Puzzle className="h-1/2 w-1/2" />}
    </span>
  );
}

/** Liquid Glass preview sheet: bottom sheet on phones, centred dialog on desktop. Escape, backdrop click and the close button dismiss it. */
function AddonPreview({
  project, kind, loader, mcVersion, installed, busy, onClose, onInstall, onUninstall, installLabel,
}: {
  project: AddonProject | SourceProject;
  kind: "plugin" | "mod";
  loader: string;
  mcVersion: string;
  installed: boolean;
  busy: boolean;
  onClose: () => void;
  onInstall: () => void;
  onUninstall?: () => void;
  installLabel: string;
}) {
  const { t, lang, dir } = useT();
  const closeRef = useRef<HTMLButtonElement>(null);
  const source = "source" in project ? project.source : null;
  const env = envBadge(project.clientSide, project.serverSide);
  const updated = formatUpdated(project.updated, lang);
  const closeFn = useRef(onClose);
  closeFn.current = onClose;
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeFn.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  // Portalled to <body>: an ancestor with a transform (the card's hover lift) would otherwise become the containing block of this fixed overlay.
  if (typeof document === "undefined") return null;
  return createPortal(
    <div dir={dir} lang={lang} data-lang={lang} className="glass-backdrop fixed inset-0 z-[80] flex items-end justify-center md:items-center md:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-app="" data-testid="addon-preview">
      <div role="dialog" aria-modal="true" aria-label={t("panel.addons.details", { name: project.title })} className="glass-sheet flex max-h-[88dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start gap-3">
          <AddonIcon src={project.icon} kind={kind} className="h-16 w-16 rounded-2xl" />
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-text-primary">{project.title}</h3>
            {project.author && <div className="text-sm text-text-secondary">{t("panel.addons.by")} <bdi>{project.author}</bdi></div>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {source && <span className="badge border border-border-subtle bg-bg-elevated text-text-primary">{source === "modrinth" ? "Modrinth" : "CurseForge"}</span>}
              <span className="badge border border-border-subtle bg-bg-elevated text-accent-fg">{loader} · {mcVersion}</span>
              {env && <span className="badge border border-border-subtle bg-bg-elevated text-text-primary" title={env.hint}>{env.label}</span>}
            </div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t("panel.addons.closePreview")} className="glass-press rounded-lg p-2 text-text-secondary hover:text-text-primary"><X className="h-4 w-4" /></button>
        </div>
        <p className="whitespace-pre-line text-sm leading-relaxed text-text-primary">{project.description || t("panel.addons.noDesc")}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-text-secondary">
          <span className="inline-flex items-center gap-1"><Download className="h-3.5 w-3.5" /> {t("panel.addons.downloads", { n: project.downloads.toLocaleString("en-US") })}</span>
          {updated && <span>{t("panel.addons.updatedOn")} {updated}</span>}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>{t("ui.close")}</button>
          {installed ? (
            <button type="button" className="btn-ghost btn-sm text-status-offline" disabled={busy} onClick={onUninstall}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} {t("panel.addons.uninstall")}</button>
          ) : (
            <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={onInstall}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} {installLabel}</button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

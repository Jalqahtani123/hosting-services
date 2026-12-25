"use client";

import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Puzzle, Trash2, Upload } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/primitives";
import { installAddon, listAddons, toggleAddon, type AddonFile } from "@/actions/tools";
import { checkAddonUpdates, updateAddon } from "@/actions/files-extra";
import type { AddonUpdate } from "@/lib/updates-core";
import { deleteFiles } from "@/actions/server";
import { findInstalledFile, loaderLabel } from "@/lib/addon-catalog";
import { addonTabLabel, type SourceProject } from "@/lib/addon-sources";
import { uploadWithProgress } from "@/lib/upload-client";
import { formatBytes } from "@/lib/utils";
import { AddonCard } from "./addon-cards";
import { AddonGrid } from "./addon-grid";
import { DropZone, ProgressBar } from "./drop-zone";
import { PanelCard, ToolHeader } from "./tool-header";
import { toolLabel, type ToolDef } from "./tools";
import { useT } from "@/components/i18n-provider";

export function PluginsTool({ serverId, software, version }: { serverId: string; software: string; version: string }) {
  const { t, rich } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const modded = software === "FABRIC" || software === "FORGE" || software === "NEOFORGE";
  const [data, setData] = useState<{ folder: string; files: AddonFile[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ pct: number; label: string } | null>(null);
  const [extractZip, setExtractZip] = useState(true);
  const [installing, setInstalling] = useState<string | null>(null);
  const [updates, setUpdates] = useState<{ addons: AddonUpdate[]; paper: { current: number; latest: number; version: string } | null } | null>(null);
  const [checking, setChecking] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(() => listAddons(serverId).then((r) => (r.ok ? (setData(r.data ?? null), setError(null)) : setError(r.error))), [serverId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function install(p: SourceProject, versionId?: string) {
    setInstalling(p.slug);
    const r = await run(() => installAddon(serverId, p.ref, versionId, p.source, p.projectType), { refresh: false });
    setInstalling(null);
    if (r.ok) void load();
  }

  async function uninstall(p: SourceProject) {
    const file = findInstalledFile(p, data?.files ?? []);
    if (!file) return;
    if (!(await confirm({ title: t("panel.addons.uninstallTitle", { name: p.title }), body: t("panel.addons.uninstallBody", { file: file.name }), confirmLabel: t("panel.addons.uninstall") }))) return;
    setInstalling(p.slug);
    const r = await run(() => deleteFiles(serverId, [file.path]), { refresh: false, success: t("panel.addons.uninstalled", { name: p.title }) });
    setInstalling(null);
    if (r.ok) void load();
  }

  async function uploadFiles(files: File[]) {
    if (!data || upload) return;
    const ok = files.filter((f) => /\.(jar|zip)$/i.test(f.name));
    if (!ok.length) return void toast("error", t(extractZip ? "panel.addons.onlyJarZip" : "panel.addons.onlyJar"));
    let failed = false;
    for (const [i, f] of ok.entries()) {
      const isZip = /\.zip$/i.test(f.name);
      const form = new FormData();
      form.append("dir", data.folder);
      form.append("files", f);
      if (isZip && extractZip) form.append("extract", "true");
      const r = await uploadWithProgress(`/api/servers/${serverId}/files/upload`, form, (pct) => setUpload({ pct, label: t("panel.addons.uploading", { name: f.name, i: i + 1, n: ok.length }) }));
      if (!r.ok) {
        failed = true;
        toast("error", r.error ?? t("panel.addons.uploadFail"));
        break;
      }
    }
    setUpload(null);
    if (!failed) toast("success", t(modded ? "panel.addons.uploadedMod" : "panel.addons.uploadedPlugin"));
    void load();
  }

  const renderCard = (p: SourceProject) => {
    const file = p.projectType === "modpack" ? undefined : findInstalledFile(p, data?.files ?? []);
    return (
      <AddonCard
        key={`${p.source}:${p.ref}`}
        serverId={serverId}
        project={p}
        loader={loaderLabel(software)}
        mcVersion={version}
        kind={modded ? "mod" : "plugin"}
        installed={!!file}
        installedFile={file}
        onToggled={() => void load()}
        busy={installing === p.slug}
        onInstall={(v) => void install(p, v)}
        onUninstall={() => void uninstall(p)}
      />
    );
  };

  if (software === "VANILLA" || software === "BEDROCK")
    return (
      <div>
        <ToolHeader icon={<Puzzle className="h-5 w-5" />} title={t("panel.tool.plugins")}>{t("panel.addons.plugin1")}</ToolHeader>
        <EmptyState title={t(software === "VANILLA" ? "panel.addons.noVanilla" : "panel.addons.noBedrock")}>{rich("panel.addons.switch")}</EmptyState>
      </div>
    );

  return (
    <DropZone onFiles={(f) => void uploadFiles(f)} label={t("panel.addons.drop", { folder: data?.folder ?? t("panel.addons.theServer") })} disabled={!data || !!upload}>
    <div className="space-y-5">
      <ToolHeader icon={<Puzzle className="h-5 w-5" />} title={toolLabel(t, { id: "plugins", label: addonTabLabel(software) } as ToolDef)}>
        {modded ? t("panel.addons.modsIntro") : t("panel.addons.pluginsIntro")} {t("panel.addons.install")}
      </ToolHeader>
      {error && <p className="rounded-xl bg-status-pending/10 px-4 py-3 text-sm text-status-pending">{error}</p>}
      <PanelCard
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-text-primary">{t(modded ? "panel.addons.installedMods" : "panel.addons.installedPlugins", { n: data?.files.length ?? 0 })}</h3>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary" title={t("panel.addons.zipHint")}>
              <input type="checkbox" className="h-4 w-4 accent-accent-primary" checked={extractZip} onChange={(e) => setExtractZip(e.target.checked)} data-testid="extract-zip" /> {t("panel.fm.autoExtractShort")}
            </label>
            <button className="btn-ghost btn-sm" disabled={!!upload} onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" /> {t("panel.addons.upload")}</button>
          </div>
          <input ref={input} type="file" accept=".jar,.zip" multiple hidden onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </div>
        {upload && <ProgressBar pct={upload.pct} label={upload.label} />}
        {data && data.files.length === 0 && (
          <EmptyState icon={<Puzzle className="h-6 w-6" />} title={t(modded ? "panel.addons.noMods" : "panel.addons.noPlugins")} action={<button className="btn-ghost btn-sm" onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" /> {t("panel.addons.upload")}</button>}>
            {t("panel.addons.emptyHint")}
          </EmptyState>
        )}
        <ul className="divide-y divide-border-subtle">
          {data?.files.map((f) => (
            <li key={f.path} className="flex items-center gap-3 py-2">
              <Puzzle data-contrast={f.enabled ? undefined : "keep"} className={`h-4 w-4 ${f.enabled ? "text-accent-fg" : "text-text-muted"}`} />
              <span dir="ltr" className={`flex-1 text-start font-mono text-sm ${f.enabled ? "text-text-primary" : "text-text-secondary line-through"}`}>{f.name}</span>
              <span dir="ltr" className="text-xs text-text-secondary">{formatBytes(f.size)}</span>
              <OptimisticToggle checked={f.enabled} ariaLabel={f.name} refresh={false} action={(v) => toggleAddon(serverId, f.path, v)} onDone={() => void load()} />
              <button className="rounded p-1.5 text-text-secondary hover:text-status-offline" title={t("panel.fm.delete")} aria-label={`${t("panel.fm.delete")} ${f.name}`} onClick={async () => { if (await confirm({ title: t("panel.fm.deleteName", { name: f.name }), confirmLabel: t("panel.fm.delete") })) { await run(() => deleteFiles(serverId, [f.path]), { refresh: false }); void load(); } }}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </PanelCard>
      <PanelCard className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-text-primary">{t("panel.addons.updates")}</h3>
          <button
            className="btn-ghost btn-sm"
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              setUpdateError(null);
              const r = await checkAddonUpdates(serverId);
              setChecking(false);
              if (r.ok) setUpdates(r.data ?? null);
              else setUpdateError(r.error);
            }}
          >
            {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {t("panel.addons.check")}
          </button>
        </div>
        <p className="text-xs text-text-secondary">{t(modded ? "panel.addons.compareMods" : "panel.addons.comparePlugins")}</p>
        {updateError && <p className="text-sm text-status-pending">{t("panel.addons.checkFail")} {updateError}</p>}
        {updates && (
          <ul className="divide-y divide-border-subtle text-sm" data-testid="update-list">
            {updates.paper && (
              <li className="flex items-center justify-between py-2">
                <span className="text-text-primary" dir="ltr">Paper {updates.paper.version} build #{updates.paper.current}</span>
                {updates.paper.latest > updates.paper.current ? (
                  <span className="badge bg-status-pending/10 text-status-pending">{t("panel.addons.paperUpdate", { n: updates.paper.latest })}</span>
                ) : (
                  <span className="badge bg-accent-muted text-accent-fg">{t("panel.addons.upToDate")}</span>
                )}
              </li>
            )}
            {updates.addons.map((a) => (
              <li key={a.file} className="flex flex-wrap items-center gap-2 py-2">
                <span dir="ltr" className="flex-1 text-start font-mono text-xs text-text-primary">{a.file.split("/").pop()}</span>
                {a.updateAvailable ? (
                  <>
                    <span className="badge bg-status-pending/10 text-status-pending">{t("panel.addons.updateAvail")} <bdi dir="ltr">{a.current} → {a.latest}</bdi></span>
                    <button className="btn-primary btn-sm" disabled={pending} onClick={async () => { const r = await run(() => updateAddon(serverId, a.file), { refresh: false }); if (r.ok) { void load(); setUpdates(null); } }}>{t("panel.addons.update")}</button>
                  </>
                ) : a.current ? (
                  <span className="badge bg-accent-muted text-accent-fg">{t("panel.addons.upToDate")} (<bdi dir="ltr">{a.current}</bdi>)</span>
                ) : (
                  <span className="badge bg-bg-elevated text-text-secondary">{t("panel.addons.manual")}</span>
                )}
              </li>
            ))}
            {!updates.addons.length && !updates.paper && <li className="py-2 text-text-secondary">{t(modded ? "panel.addons.nothingMods" : "panel.addons.nothingPlugins")}</li>}
          </ul>
        )}
      </PanelCard>
      <PanelCard className="space-y-4">
        <h3 className="font-semibold text-text-primary">{t("panel.addons.find")}</h3>
        <AddonGrid
          serverId={serverId}
          projectType={modded ? "mod" : "plugin"}
          modded={modded}
          placeholder={t(modded ? "panel.addons.searchMods" : "panel.addons.searchPlugins")}
          renderCard={renderCard}
        />
      </PanelCard>
    </div>
    </DropZone>
  );
}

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
import type { Lang } from "@/lib/i18n-dict";
import { AddonGrid } from "./addon-grid";
import { DropZone, ProgressBar } from "./drop-zone";
import { PanelCard, ToolHeader } from "./tool-header";

export function PluginsTool({ serverId, software, version, lang = "en" }: { serverId: string; software: string; version: string; lang?: Lang }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const modded = software === "FABRIC" || software === "FORGE" || software === "NEOFORGE";
  const word = modded ? "mod" : "plugin";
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
    if (!(await confirm({ title: `Uninstall ${p.title}?`, body: `This deletes ${file.name}. Its config folder is kept.`, confirmLabel: "Uninstall" }))) return;
    setInstalling(p.slug);
    const r = await run(() => deleteFiles(serverId, [file.path]), { refresh: false, success: `${p.title} uninstalled, restart to apply` });
    setInstalling(null);
    if (r.ok) void load();
  }

  async function uploadFiles(files: File[]) {
    if (!data || upload) return;
    const ok = files.filter((f) => /\.(jar|zip)$/i.test(f.name));
    if (!ok.length) return void toast("error", `Only .jar${extractZip ? " and .zip" : ""} files can be uploaded here`);
    let failed = false;
    for (const [i, f] of ok.entries()) {
      const isZip = /\.zip$/i.test(f.name);
      const form = new FormData();
      form.append("dir", data.folder);
      form.append("files", f);
      if (isZip && extractZip) form.append("extract", "true");
      const r = await uploadWithProgress(`/api/servers/${serverId}/files/upload`, form, (pct) => setUpload({ pct, label: `Uploading ${f.name} (${i + 1} of ${ok.length})` }));
      if (!r.ok) {
        failed = true;
        toast("error", r.error ?? "Upload failed");
        break;
      }
    }
    setUpload(null);
    if (!failed) toast("success", `Uploaded, restart to load the ${word}(s)`);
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
        lang={lang}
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
        <ToolHeader icon={<Puzzle className="h-5 w-5" />} title="Plugins">Plugins add features like ranks, homes and minigames.</ToolHeader>
        <EmptyState title={`${software === "VANILLA" ? "Vanilla" : "Bedrock"} servers can't run plugins`}>Switch to Paper or Purpur in <b>Versions</b> to use plugins (your world is kept).</EmptyState>
      </div>
    );

  return (
    <DropZone onFiles={(f) => void uploadFiles(f)} label={`Drop .jar or .zip files to add them to ${data?.folder ?? "the server"}`} disabled={!data || !!upload}>
    <div className="space-y-5">
      <ToolHeader icon={<Puzzle className="h-5 w-5" />} title={addonTabLabel(software)}>
        {modded ? "Mods change the game for everyone on the server." : "Plugins add features like ranks, homes, economies and minigames."} Install in one click from
        Modrinth and CurseForge, paste a project link, or drop your own .jar or .zip files anywhere on this page. Changes apply after a restart.
      </ToolHeader>
      {error && <p className="rounded-xl bg-status-pending/10 px-4 py-3 text-sm text-status-pending">{error}</p>}
      <PanelCard
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-text-primary">Installed {word}s ({data?.files.length ?? 0})</h3>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary" title="A dropped .zip is unpacked straight into the folder">
              <input type="checkbox" className="h-4 w-4 accent-accent-primary" checked={extractZip} onChange={(e) => setExtractZip(e.target.checked)} data-testid="extract-zip" /> Auto-extract .zip
            </label>
            <button className="btn-ghost btn-sm" disabled={!!upload} onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" /> Upload .jar / .zip</button>
          </div>
          <input ref={input} type="file" accept=".jar,.zip" multiple hidden onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </div>
        {upload && <ProgressBar pct={upload.pct} label={upload.label} />}
        {data && data.files.length === 0 && (
          <EmptyState icon={<Puzzle className="h-6 w-6" />} title={`No ${word}s yet`} action={<button className="btn-ghost btn-sm" onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" /> Upload .jar / .zip</button>}>
            Drag .jar files anywhere on this page, upload one, or install from the list below.
          </EmptyState>
        )}
        <ul className="divide-y divide-border-subtle">
          {data?.files.map((f) => (
            <li key={f.path} className="flex items-center gap-3 py-2">
              <Puzzle data-contrast={f.enabled ? undefined : "keep"} className={`h-4 w-4 ${f.enabled ? "text-accent-fg" : "text-text-muted"}`} />
              <span className={`flex-1 font-mono text-sm ${f.enabled ? "text-text-primary" : "text-text-secondary line-through"}`}>{f.name}</span>
              <span className="text-xs text-text-secondary">{formatBytes(f.size)}</span>
              <OptimisticToggle checked={f.enabled} ariaLabel={f.name} refresh={false} action={(v) => toggleAddon(serverId, f.path, v)} onDone={() => void load()} />
              <button className="rounded p-1.5 text-text-secondary hover:text-status-offline" title="Delete" onClick={async () => { if (await confirm({ title: `Delete ${f.name}?`, confirmLabel: "Delete" })) { await run(() => deleteFiles(serverId, [f.path]), { refresh: false }); void load(); } }}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </PanelCard>
      <PanelCard className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-text-primary">Updates</h3>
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
            {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Check for updates
          </button>
        </div>
        <p className="text-xs text-text-secondary">Compares every installed {word} with Modrinth (and Paper builds). Updating takes a backup first.</p>
        {updateError && <p className="text-sm text-status-pending">Couldn&apos;t check right now: {updateError}</p>}
        {updates && (
          <ul className="divide-y divide-border-subtle text-sm" data-testid="update-list">
            {updates.paper && (
              <li className="flex items-center justify-between py-2">
                <span className="text-text-primary">Paper {updates.paper.version} build #{updates.paper.current}</span>
                {updates.paper.latest > updates.paper.current ? (
                  <span className="badge bg-status-pending/10 text-status-pending">Update available: build #{updates.paper.latest}, restart installs it</span>
                ) : (
                  <span className="badge bg-accent-muted text-accent-fg">Up to date</span>
                )}
              </li>
            )}
            {updates.addons.map((a) => (
              <li key={a.file} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1 font-mono text-xs text-text-primary">{a.file.split("/").pop()}</span>
                {a.updateAvailable ? (
                  <>
                    <span className="badge bg-status-pending/10 text-status-pending">Update available: {a.current} → {a.latest}</span>
                    <button className="btn-primary btn-sm" disabled={pending} onClick={async () => { const r = await run(() => updateAddon(serverId, a.file), { refresh: false }); if (r.ok) { void load(); setUpdates(null); } }}>Update</button>
                  </>
                ) : a.current ? (
                  <span className="badge bg-accent-muted text-accent-fg">Up to date ({a.current})</span>
                ) : (
                  <span className="badge bg-bg-elevated text-text-secondary">Not from Modrinth, check manually</span>
                )}
              </li>
            ))}
            {!updates.addons.length && !updates.paper && <li className="py-2 text-text-secondary">Nothing to check yet. Install a {word} first and it will appear here.</li>}
          </ul>
        )}
      </PanelCard>
      <PanelCard className="space-y-4">
        <h3 className="font-semibold text-text-primary">Find &amp; install</h3>
        <AddonGrid
          serverId={serverId}
          projectType={modded ? "mod" : "plugin"}
          modded={modded}
          placeholder={`Search ${word}s or paste a Modrinth / CurseForge link`}
          renderCard={renderCard}
        />
      </PanelCard>
    </div>
    </DropZone>
  );
}

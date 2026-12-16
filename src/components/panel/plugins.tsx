"use client";

import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, Puzzle, Search, Trash2, Upload } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/primitives";
import { getAddonCards, installAddon, listAddons, searchAddons, toggleAddon, type AddonFile } from "@/actions/tools";
import { checkAddonUpdates, updateAddon } from "@/actions/files-extra";
import type { AddonUpdate } from "@/lib/updates-core";
import { deleteFiles } from "@/actions/server";
import { essentialsFor, findInstalledFile, loaderLabel, packsFor, type AddonPack, type AddonProject } from "@/lib/addon-catalog";
import { formatBytes } from "@/lib/utils";
import { AddonCard } from "./addon-cards";
import { PanelCard, ToolHeader } from "./tool-header";

export function PluginsTool({ serverId, software, version }: { serverId: string; software: string; version: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const modded = software === "FABRIC" || software === "FORGE" || software === "NEOFORGE";
  const word = modded ? "mod" : "plugin";
  const [data, setData] = useState<{ folder: string; files: AddonFile[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<AddonProject[] | null>(null);
  const [popular, setPopular] = useState<AddonProject[] | null>(null);
  const [pack, setPack] = useState<{ id: string; step: number; total: number; label: string } | null>(null);
  const [packNotes, setPackNotes] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [view, setView] = useState<"presets" | "essentials" | "search">("presets");
  const [installing, setInstalling] = useState<string | null>(null);
  const [updates, setUpdates] = useState<{ addons: AddonUpdate[]; paper: { current: number; latest: number; version: string } | null } | null>(null);
  const [checking, setChecking] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(() => listAddons(serverId).then((r) => (r.ok ? (setData(r.data ?? null), setError(null)) : setError(r.error))), [serverId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function install(slug: string, versionId?: string) {
    setInstalling(slug);
    const r = await run(() => installAddon(serverId, slug, versionId), { refresh: false });
    setInstalling(null);
    if (r.ok) void load();
  }

  async function uninstall(p: AddonProject) {
    const file = findInstalledFile(p, data?.files ?? []);
    if (!file) return;
    if (!(await confirm({ title: `Uninstall ${p.title}?`, body: `This deletes ${file.name}. Its config folder is kept.`, confirmLabel: "Uninstall" }))) return;
    setInstalling(p.slug);
    const r = await run(() => deleteFiles(serverId, [file.path]), { refresh: false, success: `${p.title} uninstalled, restart to apply` });
    setInstalling(null);
    if (r.ok) void load();
  }

  /** Installs a pack one project at a time, skipping what is already installed, with a live "2 of 4" status. */
  async function installPack(pk: AddonPack) {
    setPackNotes([]);
    const notes: string[] = [];
    let done = 0;
    for (let i = 0; i < pk.slugs.length; i++) {
      const slug = pk.slugs[i];
      setPack({ id: pk.id, step: i + 1, total: pk.slugs.length, label: slug });
      if (findInstalledFile({ slug, title: slug }, data?.files ?? [])) {
        notes.push(`${slug}: already installed`);
        continue;
      }
      const r = await installAddon(serverId, slug);
      if (r.ok) done += 1;
      else notes.push(`${slug}: ${r.error}`);
    }
    setPack(null);
    setPackNotes(notes);
    toast(notes.some((n) => !n.endsWith("already installed")) ? "error" : "success", `${pk.name}: ${done} of ${pk.slugs.length} installed, restart the server to load ${done === 1 ? "it" : "them"}`);
    void load();
  }

  useEffect(() => {
    if (view !== "essentials" || popular) return;
    void getAddonCards(serverId, essentialsFor(modded, software).map((p) => p.slug)).then((r) => setPopular(r.ok ? (r.data ?? []) : []));
  }, [view, popular, serverId, modded, software]);

  async function uploadJars(files: File[]) {
    if (!data || !files.length) return;
    const form = new FormData();
    form.append("dir", data.folder);
    files.filter((f) => f.name.endsWith(".jar")).forEach((f) => form.append("files", f));
    const res = await fetch(`/api/servers/${serverId}/files/upload`, { method: "POST", body: form });
    if (res.ok) {
      toast("success", `Uploaded, restart to load the ${word}(s)`);
      void load();
    } else toast("error", ((await res.json()) as { error?: string }).error ?? "Upload failed");
  }


  const renderCard = (p: AddonProject) => (
    <AddonCard
      key={p.slug}
      serverId={serverId}
      project={p}
      loader={loaderLabel(software)}
      mcVersion={version}
      kind={modded ? "mod" : "plugin"}
      installed={!!findInstalledFile(p, data?.files ?? [])}
      busy={installing === p.slug}
      onInstall={(v) => void install(p.slug, v)}
      onUninstall={() => void uninstall(p)}
    />
  );

  if (software === "VANILLA" || software === "BEDROCK")
    return (
      <div>
        <ToolHeader icon={<Puzzle className="h-5 w-5" />} title="Plugins">Plugins add features like ranks, homes and minigames.</ToolHeader>
        <EmptyState title={`${software === "VANILLA" ? "Vanilla" : "Bedrock"} servers can't run plugins`}>Switch to Paper or Purpur in <b>Versions</b> to use plugins (your world is kept).</EmptyState>
      </div>
    );

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Puzzle className="h-5 w-5" />} title={modded ? "Mods" : "Plugins"}>
        {modded ? "Mods change the game for everyone on the server." : "Plugins add features like ranks, homes, economies and minigames."} Install from the
        library below, search thousands on Modrinth, or drop your own .jar files. Changes apply after a restart.
      </ToolHeader>
      {error && <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-300">{error}</p>}
      <PanelCard
        className="space-y-3"
      >
        <div
          className="flex items-center justify-between"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void uploadJars(Array.from(e.dataTransfer.files));
          }}
        >
          <h3 className="font-semibold text-white">Installed {word}s ({data?.files.length ?? 0})</h3>
          <button className="btn-ghost btn-sm" onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" /> Upload .jar</button>
          <input ref={input} type="file" accept=".jar" multiple hidden onChange={(e) => { void uploadJars(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </div>
        {data && data.files.length === 0 && <p className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-500">No {word}s yet, drag .jar files here or install one below.</p>}
        <ul className="divide-y divide-white/5">
          {data?.files.map((f) => (
            <li key={f.path} className="flex items-center gap-3 py-2">
              <Puzzle className={`h-4 w-4 ${f.enabled ? "text-indigo-300" : "text-slate-600"}`} />
              <span className={`flex-1 font-mono text-sm ${f.enabled ? "text-white" : "text-slate-500 line-through"}`}>{f.name}</span>
              <span className="text-xs text-slate-500">{formatBytes(f.size)}</span>
              <OptimisticToggle checked={f.enabled} refresh={false} action={(v) => toggleAddon(serverId, f.path, v)} onDone={() => void load()} />
              <button className="rounded p-1.5 text-slate-500 hover:text-red-400" title="Delete" onClick={async () => { if (await confirm({ title: `Delete ${f.name}?`, confirmLabel: "Delete" })) { await run(() => deleteFiles(serverId, [f.path]), { refresh: false }); void load(); } }}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </PanelCard>
      <PanelCard className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-white">Updates</h3>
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
        <p className="text-xs text-slate-400">Compares every installed {word} with Modrinth (and Paper builds). Updating takes a backup first.</p>
        {updateError && <p className="text-sm text-amber-300">Couldn&apos;t check right now: {updateError}</p>}
        {updates && (
          <ul className="divide-y divide-white/5 text-sm" data-testid="update-list">
            {updates.paper && (
              <li className="flex items-center justify-between py-2">
                <span className="text-white">Paper {updates.paper.version} build #{updates.paper.current}</span>
                {updates.paper.latest > updates.paper.current ? (
                  <span className="badge bg-amber-500/15 text-amber-300">Update available: build #{updates.paper.latest}, restart installs it</span>
                ) : (
                  <span className="badge bg-emerald-500/15 text-emerald-300">Up to date</span>
                )}
              </li>
            )}
            {updates.addons.map((a) => (
              <li key={a.file} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1 font-mono text-xs text-white">{a.file.split("/").pop()}</span>
                {a.updateAvailable ? (
                  <>
                    <span className="badge bg-amber-500/15 text-amber-300">Update available: {a.current} → {a.latest}</span>
                    <button className="btn-primary btn-sm" disabled={pending} onClick={async () => { const r = await run(() => updateAddon(serverId, a.file), { refresh: false }); if (r.ok) { void load(); setUpdates(null); } }}>Update</button>
                  </>
                ) : a.current ? (
                  <span className="badge bg-emerald-500/15 text-emerald-300">Up to date ({a.current})</span>
                ) : (
                  <span className="badge bg-white/10 text-slate-400">Not from Modrinth, check manually</span>
                )}
              </li>
            ))}
            {!updates.addons.length && !updates.paper && <li className="py-2 text-slate-500">Nothing to check yet.</li>}
          </ul>
        )}
      </PanelCard>
      <PanelCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-white">Find &amp; install</h3>
          <div className="inline-flex rounded-lg border border-white/10 bg-black/20 p-0.5 text-xs" role="tablist" aria-label="Catalog view">
            {(["presets", "essentials", "search"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={view === t}
                data-testid={`addon-tab-${t}`}
                onClick={() => setView(t)}
                className={`min-h-8 rounded-md px-3 py-1 font-medium transition ${view === t ? "bg-white/15 text-white" : "text-slate-300 hover:text-white"}`}
              >
                {t === "presets" ? "One-Click Presets" : t === "essentials" ? "Popular" : "Search Modrinth"}
              </button>
            ))}
          </div>
        </div>
        {view === "presets" && (
          <div className="space-y-3" data-testid="addon-presets">
            <div className="grid gap-3 sm:grid-cols-2">
              {packsFor(software).map((pk) => {
                const have = pk.slugs.filter((s) => findInstalledFile({ slug: s, title: s }, data?.files ?? [])).length;
                const running = pack?.id === pk.id;
                return (
                  <div key={pk.id} className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-black/20 p-4" data-testid="addon-pack">
                    <div className="font-semibold text-white">{pk.name}</div>
                    <p className="text-sm text-slate-300">{pk.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {pk.slugs.map((s) => <span key={s} className="badge bg-white/10 text-slate-200">{s}</span>)}
                    </div>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-slate-400" aria-live="polite">
                        {running ? `Installing ${pack.step} of ${pack.total}: ${pack.label}…` : have === pk.slugs.length ? "All installed" : `${have} of ${pk.slugs.length} installed`}
                      </span>
                      <button className="btn-primary btn-sm" disabled={!!pack || !!installing || have === pk.slugs.length} onClick={() => void installPack(pk)} data-testid="addon-pack-install">
                        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Install Pack
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {packsFor(software).length === 0 && <p className="text-sm text-slate-500">No packs for this server type yet. Use Popular or Search.</p>}
            {packNotes.length > 0 && <ul className="rounded-xl bg-amber-500/10 px-4 py-2 text-xs text-amber-200">{packNotes.map((n) => <li key={n}>{n}</li>)}</ul>}
          </div>
        )}
        {view === "essentials" && (
          <div className="grid gap-3 md:grid-cols-2" data-testid="addon-essentials">
            {popular === null && [0, 1, 2, 3].map((i) => <div key={i} className="h-44 animate-pulse rounded-2xl bg-white/5" />)}
            {popular?.length === 0 && <p className="text-sm text-slate-500 md:col-span-2">Couldn&apos;t load the catalog right now. Try Search or upload a .jar.</p>}
            {popular?.map((p) => renderCard(p))}
          </div>
        )}
        {view === "search" && (
          <>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setSearching(true);
                const r = await searchAddons(serverId, query);
                setSearching(false);
                if (r.ok) setHits(r.data ?? []);
                else toast("error", r.error);
              }}
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input className="input pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${word}s, e.g. "homes" or "voice chat"`} aria-label="Search Modrinth" />
              </div>
              <button className="btn-primary" disabled={searching || pending}>{searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}</button>
            </form>
            {hits && hits.length === 0 && <p className="text-sm text-slate-500">No compatible results for this server version.</p>}
            <div className="grid gap-3 md:grid-cols-2" data-testid="addon-results">{hits?.map((h) => renderCard(h))}</div>
          </>
        )}
      </PanelCard>
    </div>
  );
}

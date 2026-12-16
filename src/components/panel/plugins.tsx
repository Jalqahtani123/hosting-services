"use client";

import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, Puzzle, Search, Trash2, Upload } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/primitives";
import { installAddon, listAddons, searchAddons, toggleAddon, type AddonFile } from "@/actions/tools";
import { checkAddonUpdates, updateAddon } from "@/actions/files-extra";
import type { AddonUpdate } from "@/lib/updates-core";
import { deleteFiles } from "@/actions/server";
import { essentialsFor } from "@/lib/addon-catalog";
import { formatBytes } from "@/lib/utils";
import type { SearchHit } from "@/lib/modrinth";
import { PanelCard, ToolHeader } from "./tool-header";

export function PluginsTool({ serverId, software }: { serverId: string; software: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const modded = software === "FABRIC" || software === "FORGE" || software === "NEOFORGE";
  const word = modded ? "mod" : "plugin";
  const [data, setData] = useState<{ folder: string; files: AddonFile[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [view, setView] = useState<"essentials" | "search">("essentials");
  const [installing, setInstalling] = useState<string | null>(null);
  const [updates, setUpdates] = useState<{ addons: AddonUpdate[]; paper: { current: number; latest: number; version: string } | null } | null>(null);
  const [checking, setChecking] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(() => listAddons(serverId).then((r) => (r.ok ? (setData(r.data ?? null), setError(null)) : setError(r.error))), [serverId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function install(slug: string) {
    setInstalling(slug);
    const r = await run(() => installAddon(serverId, slug), { refresh: false });
    setInstalling(null);
    if (r.ok) void load();
  }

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

  const picks = essentialsFor(modded, software);
  const installed = new Set((data?.files ?? []).map((f) => f.name.toLowerCase()));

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
      <PanelCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-white">Find &amp; install</h3>
          <div className="inline-flex rounded-lg border border-white/10 bg-black/20 p-0.5 text-xs" role="tablist" aria-label="Catalog view">
            {(["essentials", "search"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={view === t}
                data-testid={`addon-tab-${t}`}
                onClick={() => setView(t)}
                className={`min-h-8 rounded-md px-3 py-1 font-medium transition ${view === t ? "bg-white/15 text-white" : "text-slate-300 hover:text-white"}`}
              >
                {t === "essentials" ? "Popular / Essentials" : "Search Modrinth"}
              </button>
            ))}
          </div>
        </div>
        {view === "essentials" && (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="addon-essentials">
            {picks.map((p) => {
              const done = [...installed].some((n) => n.includes(p.slug.replace(/-/g, "")) || n.includes(p.slug));
              return (
                <div key={p.slug} className="flex items-center gap-3 rounded-xl border border-white/10 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-white">{p.name}</div>
                    <div className="truncate text-xs text-slate-400">{p.description}</div>
                  </div>
                  <button className="btn-ghost btn-sm" disabled={!!installing || done} onClick={() => install(p.slug)}>
                    {installing === p.slug ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : done ? "Installed" : <><Download className="h-3.5 w-3.5" /> Install</>}
                  </button>
                </div>
              );
            })}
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
        <div className="grid gap-2 md:grid-cols-2">
          {hits?.map((h) => (
            <div key={h.slug} className="flex items-center gap-3 rounded-xl border border-white/10 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {h.icon ? <img src={h.icon} alt="" className="h-10 w-10 rounded-lg" /> : <Puzzle className="h-10 w-10 text-slate-600" />}
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-white">{h.title}</div>
                <div className="line-clamp-2 text-xs text-slate-400">{h.description}</div>
              </div>
              <button className="btn-ghost btn-sm" disabled={!!installing} onClick={() => install(h.slug)}>
                {installing === h.slug ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Install"}
              </button>
            </div>
          ))}
        </div>
          </>
        )}
      </PanelCard>
    </div>
  );
}

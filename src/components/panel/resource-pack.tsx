"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Package, RotateCw, Trash2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Toggle } from "@/components/ui/primitives";
import { applyUploadedPack, getResourcePack, installResourcePack, removeResourcePack, saveResourcePack } from "@/actions/tools";
import { serverPower } from "@/actions/server";
import { useToast } from "@/components/ui/toast";
import { uploadWithProgress } from "@/lib/upload-client";
import type { SourceProject } from "@/lib/addon-sources";
import { PACK_DIR, PROMPT_MAX, type ResourcePackState } from "@/lib/resource-pack";
import { PanelCard, ToolHeader } from "./tool-header";
import { AddonCard } from "./addon-cards";
import { AddonGrid } from "./addon-grid";
import { DropZone, ProgressBar } from "./drop-zone";

/** Resource Pack: a link to a .zip that every player downloads automatically when they join. */
export function ResourcePackTool({ serverId, canEdit, mcVersion = "" }: { serverId: string; canEdit: boolean; mcVersion?: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const [upload, setUpload] = useState<{ pct: number; label: string } | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [current, setCurrent] = useState<ResourcePackState | null | undefined>(undefined);
  const [url, setUrl] = useState("");
  const [required, setRequired] = useState(false);
  const [prompt, setPrompt] = useState("");

  useEffect(() => {
    void getResourcePack(serverId).then((r) => {
      const v = r.ok ? (r.data ?? null) : null;
      setCurrent(v && v.url ? v : null);
      if (v?.url) {
        setUrl(v.url);
        setRequired(v.required);
        setPrompt(v.prompt);
      }
    });
  }, [serverId]);

  async function save() {
    const r = await run(() => saveResourcePack(serverId, { url, required, prompt }), { refresh: false });
    if (r.ok && r.data) {
      setCurrent(r.data);
      setUrl(r.data.url);
      setNeedsRestart(true);
    }
  }

  function applied(state: ResourcePackState) {
    setCurrent(state);
    setUrl(state.url);
    setNeedsRestart(true);
  }

  async function installFromSource(p: SourceProject) {
    setInstalling(p.slug);
    const r = await run(() => installResourcePack(serverId, { source: p.source, ref: p.ref, required, prompt }), { refresh: false });
    setInstalling(null);
    if (r.ok && r.data) applied(r.data);
  }

  /** A dropped .zip: upload it, then fingerprint it and point server.properties at it. */
  async function dropped(files: File[]) {
    const f = files.find((x) => /\.zip$/i.test(x.name));
    if (!f || upload || !canEdit) return void (!f && toast("error", "Drop a resource pack .zip file"));
    const form = new FormData();
    form.append("dir", PACK_DIR);
    form.append("files", f);
    const up = await uploadWithProgress(`/api/servers/${serverId}/files/upload`, form, (pct) => setUpload({ pct, label: `Uploading ${f.name}` }));
    if (!up.ok) {
      setUpload(null);
      return void toast("error", up.error ?? "Upload failed");
    }
    setUpload({ pct: 100, label: "Fingerprinting and applying…" });
    const r = await run(() => applyUploadedPack(serverId, f.name, { required, prompt }), { refresh: false });
    setUpload(null);
    if (r.ok && r.data) applied(r.data);
  }

  async function remove() {
    if (!(await confirm({ title: "Remove the resource pack?", body: "Players will stop downloading it the next time they join after a restart.", confirmLabel: "Remove" }))) return;
    const r = await run(() => removeResourcePack(serverId), { refresh: false });
    if (r.ok) {
      setCurrent(null);
      setUrl("");
      setRequired(false);
      setPrompt("");
    }
  }

  return (
    <DropZone onFiles={(f) => void dropped(f)} label="Drop a resource pack .zip to upload and apply it" disabled={!canEdit || !!upload}>
    <div className="space-y-5">
      <ToolHeader icon={<Package className="h-5 w-5" />} title="Resource Pack">
        A resource pack changes how the game looks and sounds. Pick one from Modrinth or CurseForge, drop your own .zip anywhere on this page, or paste a link, and every player gets it automatically when they join.
      </ToolHeader>
      {current === undefined ? (
        <div className="h-40 animate-pulse motion-reduce:animate-none rounded-2xl bg-bg-elevated" />
      ) : (
        <>
          {needsRestart && (
            <PanelCard className="flex flex-wrap items-center justify-between gap-3 border-status-pending/30" >
              <div className="text-sm text-status-pending" data-testid="pack-restart">Resource pack saved. Restart the server so players get it when they join.</div>
              <button className="btn-primary btn-sm" disabled={!canEdit} onClick={async () => { const r = await run(() => serverPower(serverId, "restart"), { refresh: false }); if (r.ok) setNeedsRestart(false); }}><RotateCw className="h-3.5 w-3.5" /> Restart now</button>
            </PanelCard>
          )}
          {upload && <PanelCard><ProgressBar pct={upload.pct} label={upload.label} /></PanelCard>}
          {canEdit && (
            <PanelCard className="space-y-3">
              <h3 className="font-semibold text-text-primary">Browse Modrinth &amp; CurseForge Resource Packs</h3>
              <AddonGrid
                serverId={serverId}
                projectType="resourcepack"
                modded={false}
                showCategories={false}
                placeholder="Search resource packs or paste a project link"
                renderCard={(p) => (
                  <AddonCard
                    key={`${p.source}:${p.ref}`}
                    serverId={serverId}
                    project={p}
                    loader="Java"
                    mcVersion={mcVersion || "your version"}
                    kind="mod"
                    installed={false}
                    busy={installing === p.slug}
                    installLabel="Use pack"
                    onInstall={() => void installFromSource(p)}
                  />
                )}
              />
            </PanelCard>
          )}
          {current && (
            <PanelCard className="flex flex-wrap items-start justify-between gap-3" >
              <div className="min-w-0 space-y-1" data-testid="pack-current">
                <div className="flex items-center gap-2 font-semibold text-text-primary"><CheckCircle2 className="h-4 w-4 text-accent-primary" /> Resource pack is set</div>
                <div className="truncate font-mono text-xs text-text-secondary" title={current.url}>{current.url}</div>
                <div className="text-xs text-text-secondary">
                  {current.required ? "Players must accept it to join" : "Players can choose to skip it"} · fingerprint {current.sha1.slice(0, 10)}…
                </div>
              </div>
              {canEdit && (
                <button className="btn-ghost btn-sm text-status-offline" disabled={pending} onClick={() => void remove()} data-testid="pack-remove"><Trash2 className="h-3.5 w-3.5" /> Remove</button>
              )}
            </PanelCard>
          )}
          <PanelCard className="space-y-4">
            <h3 className="font-semibold text-text-primary">{current ? "Change the pack" : "Add a resource pack by link"}</h3>
            <label className="block">
              <span className="label">Link to the .zip file</span>
              <input className="input font-mono text-sm" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/my-pack.zip" disabled={!canEdit || pending} data-testid="pack-url" inputMode="url" autoComplete="off" spellCheck={false} />
              <span className="mt-1 block text-xs text-text-secondary">We check the link works and fingerprint the file for you. Dropbox, GitHub and Google Drive share links are converted automatically.</span>
            </label>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle px-3 py-2.5">
              <span>
                <span className="block text-sm text-text-primary">Require players to use it</span>
                <span className="block text-xs text-text-secondary">Players who decline are removed from the server.</span>
              </span>
              <Toggle checked={required} onChange={setRequired} ariaLabel="Require players to use the resource pack" />
            </div>
            <label className="block">
              <span className="label flex justify-between">Message shown to players (optional)<span className="normal-case tracking-normal text-text-secondary">{prompt.length} / {PROMPT_MAX}</span></span>
              <input className="input" value={prompt} maxLength={PROMPT_MAX} onChange={(e) => setPrompt(e.target.value)} placeholder="Our custom textures make the server feel unique" disabled={!canEdit || pending} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primary" disabled={!canEdit || pending || !url.trim()} onClick={() => void save()} data-testid="pack-save">
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />} {pending ? "Checking the file…" : "Check & save"}
              </button>
              <span className="text-xs text-text-secondary">Restart the server afterwards. Big packs can take a minute to check.</span>
            </div>
            {!canEdit && <p className="text-xs text-text-secondary">You don&apos;t have permission to change this.</p>}
          </PanelCard>
          <PanelCard className="space-y-2 text-sm text-text-secondary">
            <h3 className="font-semibold text-text-primary">Where do I put my pack online?</h3>
            <ul className="list-disc space-y-1 ps-5 text-text-secondary">
              <li>Upload the .zip to <b className="text-text-primary">GitHub</b> (a release or the repository), <b className="text-text-primary">Dropbox</b> or <b className="text-text-primary">Google Drive</b>, set it to public, and paste the share link above.</li>
              <li>Keep it under 250 MB, Minecraft refuses bigger packs. Smaller packs load faster for your players.</li>
              <li>When you update the pack, paste the link again and press <b className="text-text-primary">Check &amp; save</b> so players get the new version.</li>
            </ul>
          </PanelCard>
        </>
      )}
    </div>
    </DropZone>
  );
}

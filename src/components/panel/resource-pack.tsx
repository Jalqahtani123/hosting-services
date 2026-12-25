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
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { PanelCard, ToolHeader } from "./tool-header";
import { AddonCard } from "./addon-cards";
import { AddonGrid } from "./addon-grid";
import { DropZone, ProgressBar } from "./drop-zone";

/** Resource Pack: a link to a .zip that every player downloads automatically when they join. */
export function ResourcePackTool({ serverId, canEdit, mcVersion = "" }: { serverId: string; canEdit: boolean; mcVersion?: string }) {
  const { t, rich, lang } = useT();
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
    if (!f || upload || !canEdit) return void (!f && toast("error", t("panel.tools.rp.dropZip")));
    const form = new FormData();
    form.append("dir", PACK_DIR);
    form.append("files", f);
    const up = await uploadWithProgress(`/api/servers/${serverId}/files/upload`, form, (pct) => setUpload({ pct, label: t("panel.tools.rp.uploading", { file: f.name }) }));
    if (!up.ok) {
      setUpload(null);
      return void toast("error", up.error ? localizeMessage(lang, up.error) : t("panel.tools.uploadFailed"));
    }
    setUpload({ pct: 100, label: t("panel.tools.rp.fingerprinting") });
    const r = await run(() => applyUploadedPack(serverId, f.name, { required, prompt }), { refresh: false });
    setUpload(null);
    if (r.ok && r.data) applied(r.data);
  }

  async function remove() {
    if (!(await confirm({ title: t("panel.tools.rp.removeTitle"), body: t("panel.tools.rp.removeBody"), confirmLabel: t("panel.tools.rp.remove") }))) return;
    const r = await run(() => removeResourcePack(serverId), { refresh: false });
    if (r.ok) {
      setCurrent(null);
      setUrl("");
      setRequired(false);
      setPrompt("");
    }
  }

  return (
    <DropZone onFiles={(f) => void dropped(f)} label={t("panel.tools.rp.dropLabel")} disabled={!canEdit || !!upload}>
    <div className="space-y-5">
      <ToolHeader icon={<Package className="h-5 w-5" />} title={t("panel.tool.resourcepack")}>
        {t("panel.tools.rp.sub")}
      </ToolHeader>
      {current === undefined ? (
        <div className="h-40 animate-pulse motion-reduce:animate-none rounded-2xl bg-bg-elevated" />
      ) : (
        <>
          {needsRestart && (
            <PanelCard className="flex flex-wrap items-center justify-between gap-3 border-status-pending/30" >
              <div className="text-sm text-status-pending" data-testid="pack-restart">{t("panel.tools.rp.savedRestart")}</div>
              <button className="btn-primary btn-sm" disabled={!canEdit} onClick={async () => { const r = await run(() => serverPower(serverId, "restart"), { refresh: false }); if (r.ok) setNeedsRestart(false); }}><RotateCw className="h-3.5 w-3.5" /> {t("panel.tools.rp.restartNow")}</button>
            </PanelCard>
          )}
          {upload && <PanelCard><ProgressBar pct={upload.pct} label={upload.label} /></PanelCard>}
          {canEdit && (
            <PanelCard className="space-y-3">
              <h3 className="font-semibold text-text-primary">{t("panel.tools.rp.browse")}</h3>
              <AddonGrid
                serverId={serverId}
                projectType="resourcepack"
                modded={false}
                showCategories={false}
                placeholder={t("panel.tools.rp.search")}
                renderCard={(p) => (
                  <AddonCard
                    key={`${p.source}:${p.ref}`}
                    serverId={serverId}
                    project={p}
                    loader="Java"
                    mcVersion={mcVersion || t("panel.tools.rp.yourVersion")}
                    kind="mod"
                    installed={false}
                    busy={installing === p.slug}
                    installLabel={t("panel.tools.rp.use")}
                    onInstall={() => void installFromSource(p)}
                  />
                )}
              />
            </PanelCard>
          )}
          {current && (
            <PanelCard className="flex flex-wrap items-start justify-between gap-3" >
              <div className="min-w-0 space-y-1" data-testid="pack-current">
                <div className="flex items-center gap-2 font-semibold text-text-primary"><CheckCircle2 className="h-4 w-4 text-accent-fg" /> {t("panel.tools.rp.isSet")}</div>
                <div dir="ltr" className="truncate text-start font-mono text-xs text-text-secondary" title={current.url}>{current.url}</div>
                <div className="text-xs text-text-secondary">
                  {current.required ? t("panel.tools.rp.mustAccept") : t("panel.tools.rp.canSkip")} · {t("panel.tools.rp.fingerprint", { sha: current.sha1.slice(0, 10) })}
                </div>
              </div>
              {canEdit && (
                <button className="btn-ghost btn-sm text-status-offline" disabled={pending} onClick={() => void remove()} data-testid="pack-remove"><Trash2 className="h-3.5 w-3.5" /> {t("panel.tools.rp.remove")}</button>
              )}
            </PanelCard>
          )}
          <PanelCard className="space-y-4">
            <h3 className="font-semibold text-text-primary">{current ? t("panel.tools.rp.change") : t("panel.tools.rp.addByLink")}</h3>
            <label className="block">
              <span className="label">{t("panel.tools.rp.linkLabel")}</span>
              <input dir="ltr" className="input font-mono text-sm" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/my-pack.zip" disabled={!canEdit || pending} data-testid="pack-url" inputMode="url" autoComplete="off" spellCheck={false} />
              <span className="mt-1 block text-xs text-text-secondary">{t("panel.tools.rp.linkHelp")}</span>
            </label>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle px-3 py-2.5">
              <span>
                <span className="block text-sm text-text-primary">{t("panel.tools.rp.require")}</span>
                <span className="block text-xs text-text-secondary">{t("panel.tools.rp.requireHelp")}</span>
              </span>
              <Toggle checked={required} onChange={setRequired} ariaLabel={t("panel.tools.rp.requireAria")} />
            </div>
            <label className="block">
              <span className="label flex justify-between">{t("panel.tools.rp.message")}<span dir="ltr" className="normal-case tracking-normal text-text-secondary">{prompt.length} / {PROMPT_MAX}</span></span>
              <input className="input" value={prompt} maxLength={PROMPT_MAX} onChange={(e) => setPrompt(e.target.value)} placeholder={t("panel.tools.rp.messagePh")} disabled={!canEdit || pending} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primary" disabled={!canEdit || pending || !url.trim()} onClick={() => void save()} data-testid="pack-save">
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />} {pending ? t("panel.tools.rp.checking") : t("panel.tools.rp.checkSave")}
              </button>
              <span className="text-xs text-text-secondary">{t("panel.tools.rp.afterRestart")}</span>
            </div>
            {!canEdit && <p className="text-xs text-text-secondary">{t("panel.tools.rp.noPerm")}</p>}
          </PanelCard>
          <PanelCard className="space-y-2 text-sm text-text-secondary">
            <h3 className="font-semibold text-text-primary">{t("panel.tools.rp.whereTitle")}</h3>
            <ul className="list-disc space-y-1 ps-5 text-text-secondary">
              <li>{rich("panel.tools.rp.where1")}</li>
              <li>{t("panel.tools.rp.where2")}</li>
              <li>{rich("panel.tools.rp.where3")}</li>
            </ul>
          </PanelCard>
        </>
      )}
    </div>
    </DropZone>
  );
}

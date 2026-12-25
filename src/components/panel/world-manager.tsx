"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Globe2, Loader2, RotateCcw, Upload } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { getWorldInfo, resetWorldAction } from "@/actions/tools";
import { dateTime } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { PanelCard, ToolHeader } from "./tool-header";

type Info = { levelName: string; seed: string; dims: { name: string; sizeMb: number; modifiedAt: string }[]; totalMb: number };

export function WorldManagerTool({ serverId, serverName, canEdit }: { serverId: string; serverName: string; canEdit: boolean }) {
  const { t, lang, rich } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [seedMode, setSeedMode] = useState<"keep" | "random" | "custom">("keep");
  const [seed, setSeed] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const load = () => getWorldInfo(serverId).then((r) => (r.ok ? (setInfo(r.data ?? null), setError(null)) : setError(r.error)));
  useEffect(() => {
    void load();
  }, [serverId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function sendWorld(file: File) {
    if (!(await confirm({ title: t("panel.tools.world.replaceTitle", { file: file.name }), body: t("panel.tools.world.replaceBody"), confirmLabel: t("panel.tools.world.replaceBtn") }))) return;
    const form = new FormData();
    form.append("world", file);
    form.append("confirmed", "true"); // the dialog above is the confirmation
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/servers/${serverId}/world`);
    xhr.upload.onprogress = (e) => e.lengthComputable && setUpload(e.loaded / e.total);
    xhr.onload = () => {
      setUpload(null);
      if (xhr.status < 300) {
        toast("success", t("panel.tools.world.uploaded"));
        void load();
      } else {
        const raw = (() => { try { return (JSON.parse(xhr.responseText || "{}") as { error?: string }).error; } catch { return undefined; } })();
        toast("error", raw ? localizeMessage(lang, raw) : t("panel.tools.uploadFailed"));
      }
    };
    xhr.onerror = () => {
      setUpload(null);
      toast("error", t("panel.tools.uploadFailed"));
    };
    setUpload(0);
    xhr.send(form);
  }

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Globe2 className="h-5 w-5" />} title={t("panel.tool.world")}>
        {t("panel.tools.world.sub")}
      </ToolHeader>
      {error && <p className="rounded-xl bg-status-pending/10 px-4 py-3 text-sm text-status-pending">{error}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <PanelCard>
          <div className="text-xs uppercase tracking-wide text-text-secondary">{t("panel.tools.world.active")}</div>
          <div className="mt-1 text-2xl font-semibold text-text-primary">{info?.levelName ?? "-"}</div>
          <div className="mt-1 font-mono text-xs text-text-secondary">{info?.seed ? t("panel.tools.world.seed", { seed: "\u0000" }).split("\u0000").flatMap((part, i) => (i === 0 ? [part] : [<bdi key="s" dir="ltr">{info.seed}</bdi>, part])) : t("panel.tools.world.seed", { seed: t("panel.tools.world.seedRandom") })}</div>
        </PanelCard>
        <PanelCard>
          <div className="text-xs uppercase tracking-wide text-text-secondary">{t("panel.tools.world.size")}</div>
          <div className="mt-1 text-2xl font-semibold text-text-primary"><bdi dir="ltr">{info ? `${info.totalMb.toLocaleString()} MB` : "-"}</bdi></div>
          <div className="mt-1 text-xs text-text-secondary">{t("panel.tools.world.dims", { n: info?.dims.length ?? 0 })}</div>
        </PanelCard>
        <PanelCard>
          <div className="text-xs uppercase tracking-wide text-text-secondary">{t("panel.tools.world.saved")}</div>
          <div className="mt-1 text-lg font-semibold text-text-primary">{info?.dims[0] ? dateTime(info.dims[0].modifiedAt, lang) : "-"}</div>
          <div className="mt-1 text-xs text-text-secondary">{t("panel.tools.world.qatarTime")}</div>
        </PanelCard>
      </div>
      {info && info.dims.length > 0 && (
        <PanelCard>
          <table className="data-table">
            <thead>
              <tr><th>{t("panel.tools.world.colFolder")}</th><th>{t("panel.tools.world.colSize")}</th><th>{t("panel.tools.world.colModified")}</th></tr>
            </thead>
            <tbody>
              {info.dims.map((d) => (
                <tr key={d.name}><td dir="ltr" className="font-mono text-text-primary text-start">{d.name}</td><td><bdi dir="ltr">{d.sizeMb} MB</bdi></td><td className="text-xs text-text-secondary">{dateTime(d.modifiedAt, lang)}</td></tr>
              ))}
            </tbody>
          </table>
        </PanelCard>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <PanelCard className="flex flex-col gap-3">
          <h3 className="font-semibold text-text-primary">{t("panel.tools.world.dlTitle")}</h3>
          <p className="flex-1 text-sm text-text-secondary">{t("panel.tools.world.dlBody")}</p>
          <a className={`btn-primary ${!info?.dims.length ? "pointer-events-none opacity-50" : ""}`} href={`/api/servers/${serverId}/world`}>
            <Download className="h-4 w-4" /> {t("panel.tools.world.dlBtn")}
          </a>
        </PanelCard>
        <PanelCard className="flex flex-col gap-3">
          <h3 className="font-semibold text-text-primary">{t("panel.tools.world.upTitle")}</h3>
          <p className="flex-1 text-sm text-text-secondary">{t("panel.tools.world.upBody")}</p>
          <button className="btn-ghost" disabled={!canEdit || upload !== null} onClick={() => input.current?.click()}>
            {upload !== null ? <><Loader2 className="h-4 w-4 animate-spin" /> {Math.round(upload * 100)}%</> : <><Upload className="h-4 w-4" /> {t("panel.tools.world.upBtn")}</>}
          </button>
          <input ref={input} type="file" accept=".zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void sendWorld(f); e.target.value = ""; }} />
        </PanelCard>
        <PanelCard className="flex flex-col gap-3 border-status-offline/20">
          <h3 className="font-semibold text-text-primary">{t("panel.tools.world.resetTitle")}</h3>
          <p className="flex-1 text-sm text-text-secondary">{t("panel.tools.world.resetBody")}</p>
          <button className="btn-danger" disabled={!canEdit} onClick={() => setResetOpen(true)}>
            <RotateCcw className="h-4 w-4" /> {t("panel.tools.world.resetBtn")}
          </button>
        </PanelCard>
      </div>
      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title={t("panel.tools.world.modalTitle")}>
        <p className="text-sm text-text-secondary">{rich("panel.tools.world.modalBody", { name: info?.levelName ?? t("panel.tools.world.theWorld") })}</p>
        <div className="mt-4 space-y-2 text-sm">
          {(["keep", "random", "custom"] as const).map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="radio" checked={seedMode === m} onChange={() => setSeedMode(m)} className="accent-accent-primary" />
              {m === "keep" ? t("panel.tools.world.seedKeep") : m === "random" ? t("panel.tools.world.seedRandomOpt") : t("panel.tools.world.seedCustom")}
            </label>
          ))}
          {seedMode === "custom" && <input dir="ltr" className="input font-mono" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder={t("panel.tools.world.seedPlaceholder")} />}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setResetOpen(false)}>{t("panel.tools.world.cancel")}</button>
          <button
            className="btn-danger"
            disabled={pending}
            onClick={async () => {
              const yes = await confirm({ title: t("panel.tools.world.delConfirmTitle"), body: rich("panel.tools.world.delConfirmBody", { name: info?.levelName ?? t("panel.tools.world.theWorld") }), confirmLabel: t("panel.tools.world.delConfirmBtn"), typed: serverName });
              if (!yes) return;
              const r = await run(() => resetWorldAction(serverId, seedMode === "keep" ? null : seedMode === "random" ? "" : seed));
              if (r.ok) {
                setResetOpen(false);
                void load();
              }
            }}
          >
            {t("panel.tools.world.delConfirmBtn")}
          </button>
        </div>
      </Modal>
    </div>
  );
}

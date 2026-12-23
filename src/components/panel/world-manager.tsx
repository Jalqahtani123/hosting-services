"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Globe2, Loader2, RotateCcw, Upload } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { getWorldInfo, resetWorldAction } from "@/actions/tools";
import { dateTime } from "@/lib/utils";
import { PanelCard, ToolHeader } from "./tool-header";

type Info = { levelName: string; seed: string; dims: { name: string; sizeMb: number; modifiedAt: string }[]; totalMb: number };

export function WorldManagerTool({ serverId, serverName, canEdit }: { serverId: string; serverName: string; canEdit: boolean }) {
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
    if (!(await confirm({ title: `Replace the current world with ${file.name}?`, body: "The server stops while the world is swapped. Download a copy of the current world first if you want to keep it.", confirmLabel: "Replace world" }))) return;
    const form = new FormData();
    form.append("world", file);
    form.append("confirmed", "true"); // the dialog above is the confirmation
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/servers/${serverId}/world`);
    xhr.upload.onprogress = (e) => e.lengthComputable && setUpload(e.loaded / e.total);
    xhr.onload = () => {
      setUpload(null);
      if (xhr.status < 300) {
        toast("success", "World uploaded and installed");
        void load();
      } else toast("error", (JSON.parse(xhr.responseText || "{}") as { error?: string }).error ?? "Upload failed");
    };
    xhr.onerror = () => {
      setUpload(null);
      toast("error", "Upload failed");
    };
    setUpload(0);
    xhr.send(form);
  }

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Globe2 className="h-5 w-5" />} title="World Manager">
        Your world is the map players build in. Download a copy any time, upload a world from single-player (.zip), or start over with a brand-new world.
      </ToolHeader>
      {error && <p className="rounded-xl bg-status-pending/10 px-4 py-3 text-sm text-status-pending">{error}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <PanelCard>
          <div className="text-xs uppercase tracking-wide text-text-secondary">Active world</div>
          <div className="mt-1 text-2xl font-semibold text-text-primary">{info?.levelName ?? "-"}</div>
          <div className="mt-1 font-mono text-xs text-text-secondary">seed: {info?.seed || "random"}</div>
        </PanelCard>
        <PanelCard>
          <div className="text-xs uppercase tracking-wide text-text-secondary">World size</div>
          <div className="mt-1 text-2xl font-semibold text-text-primary">{info ? `${info.totalMb.toLocaleString()} MB` : "-"}</div>
          <div className="mt-1 text-xs text-text-secondary">{info?.dims.length ?? 0} dimension folder(s)</div>
        </PanelCard>
        <PanelCard>
          <div className="text-xs uppercase tracking-wide text-text-secondary">Last saved</div>
          <div className="mt-1 text-lg font-semibold text-text-primary">{info?.dims[0] ? dateTime(info.dims[0].modifiedAt) : "-"}</div>
          <div className="mt-1 text-xs text-text-secondary">Qatar time</div>
        </PanelCard>
      </div>
      {info && info.dims.length > 0 && (
        <PanelCard>
          <table className="data-table">
            <thead>
              <tr><th>Folder</th><th>Size</th><th>Modified</th></tr>
            </thead>
            <tbody>
              {info.dims.map((d) => (
                <tr key={d.name}><td className="font-mono text-text-primary">{d.name}</td><td>{d.sizeMb} MB</td><td className="text-xs text-text-secondary">{dateTime(d.modifiedAt)}</td></tr>
              ))}
            </tbody>
          </table>
        </PanelCard>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <PanelCard className="flex flex-col gap-3">
          <h3 className="font-semibold text-text-primary">Download world</h3>
          <p className="flex-1 text-sm text-text-secondary">Get a .zip you can open in single-player or keep as a safe copy.</p>
          <a className={`btn-primary ${!info?.dims.length ? "pointer-events-none opacity-50" : ""}`} href={`/api/servers/${serverId}/world`}>
            <Download className="h-4 w-4" /> Download .zip
          </a>
        </PanelCard>
        <PanelCard className="flex flex-col gap-3">
          <h3 className="font-semibold text-text-primary">Upload a world</h3>
          <p className="flex-1 text-sm text-text-secondary">Zip your world folder (the one with level.dat inside) and upload it here.</p>
          <button className="btn-ghost" disabled={!canEdit || upload !== null} onClick={() => input.current?.click()}>
            {upload !== null ? <><Loader2 className="h-4 w-4 animate-spin" /> {Math.round(upload * 100)}%</> : <><Upload className="h-4 w-4" /> Upload .zip</>}
          </button>
          <input ref={input} type="file" accept=".zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void sendWorld(f); e.target.value = ""; }} />
        </PanelCard>
        <PanelCard className="flex flex-col gap-3 border-status-offline/20">
          <h3 className="font-semibold text-text-primary">Reset world</h3>
          <p className="flex-1 text-sm text-text-secondary">Deletes the map and generates a fresh one. Players, plugins and settings stay.</p>
          <button className="btn-danger" disabled={!canEdit} onClick={() => setResetOpen(true)}>
            <RotateCcw className="h-4 w-4" /> Reset world…
          </button>
        </PanelCard>
      </div>
      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title="Reset the world?">
        <p className="text-sm text-text-secondary">This permanently deletes <b>{info?.levelName ?? "the world"}</b>. Download it first if you might want it back.</p>
        <div className="mt-4 space-y-2 text-sm">
          {(["keep", "random", "custom"] as const).map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="radio" checked={seedMode === m} onChange={() => setSeedMode(m)} className="accent-accent-primary" />
              {m === "keep" ? "Keep the same seed (same terrain)" : m === "random" ? "New random seed" : "Use a specific seed"}
            </label>
          ))}
          {seedMode === "custom" && <input className="input font-mono" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="e.g. -4172144997902289642" />}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setResetOpen(false)}>Cancel</button>
          <button
            className="btn-danger"
            disabled={pending}
            onClick={async () => {
              const yes = await confirm({ title: "Delete and reset the world?", body: <>This permanently deletes <b>{info?.levelName ?? "the world"}</b>. Type the server name to confirm.</>, confirmLabel: "Delete & reset world", typed: serverName });
              if (!yes) return;
              const r = await run(() => resetWorldAction(serverId, seedMode === "keep" ? null : seedMode === "random" ? "" : seed));
              if (r.ok) {
                setResetOpen(false);
                void load();
              }
            }}
          >
            Delete & reset world
          </button>
        </div>
      </Modal>
    </div>
  );
}

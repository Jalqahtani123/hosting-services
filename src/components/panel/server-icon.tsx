"use client";

import { useRef, useState } from "react";
import { ImageIcon, Trash2, Upload } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { deleteFiles } from "@/actions/server";
import { PanelCard, ToolHeader } from "./tool-header";
import { useImageOk } from "./use-image-ok";

/** Resizes any image to the 64×64 PNG Minecraft requires, in the browser. */
async function toServerIcon(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const side = Math.min(bitmap.width, bitmap.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 64, 64);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not convert image"))), "image/png"));
}

export function ServerIconTool({ serverId, iconUrl, onChanged }: { serverId: string; iconUrl: string; onChanged: () => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const icon = useImageOk(iconUrl);
  const [removed, setRemoved] = useState(false);
  const missing = removed || !icon.ok;
  const setMissing = setRemoved;

  async function upload(file: File) {
    setBusy(true);
    try {
      const png = await toServerIcon(file);
      const form = new FormData();
      form.append("dir", "/");
      form.append("files", new File([png], "server-icon.png", { type: "image/png" }));
      const res = await fetch(`/api/servers/${serverId}/files/upload`, { method: "POST", body: form });
      if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? "Upload failed");
      setMissing(false);
      toast("success", "Server icon updated — restart to show it in the server list");
      onChanged();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <ToolHeader icon={<ImageIcon className="h-5 w-5" />} title="Server Icon">
        The little picture next to your server in the multiplayer list. Upload any image — we crop and resize it to the 64×64 PNG Minecraft needs.
      </ToolHeader>
      <PanelCard className="flex flex-wrap items-center gap-6">
        <div className="flex h-32 w-32 items-center justify-center rounded-2xl border border-white/10 bg-black/40">
          {missing ? (
            <span className="text-xs text-slate-500">No icon yet</span>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={icon.ref} src={iconUrl} alt="Server icon" className="h-32 w-32 rounded-2xl [image-rendering:pixelated]" onError={icon.onError} />
          )}
        </div>
        <div className="space-y-2">
          <button className="btn-primary" disabled={busy} onClick={() => input.current?.click()}>
            <Upload className="h-4 w-4" /> {busy ? "Uploading…" : "Upload image"}
          </button>
          <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
          {!missing && (
            <button
              className="btn-ghost block"
              onClick={async () => {
                const r = await deleteFiles(serverId, ["/server-icon.png"]);
                if (r.ok) {
                  setMissing(true);
                  onChanged();
                  toast("success", "Icon removed");
                } else toast("error", r.error);
              }}
            >
              <Trash2 className="h-4 w-4" /> Remove icon
            </button>
          )}
          <p className="text-xs text-slate-500">PNG, JPG or GIF. Square images look best.</p>
        </div>
      </PanelCard>
    </div>
  );
}

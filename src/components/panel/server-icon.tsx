"use client";

import { useEffect, useRef, useState } from "react";
import { ImageIcon, Trash2, Upload } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { deleteFiles } from "@/actions/server";
import { containFit } from "@/lib/dnd-helpers";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { ToolHeader } from "./tool-header";
import { useImageOk } from "./use-image-ok";

/** Resizes any image to the 64×64 PNG Minecraft requires, in the browser (whole image visible, transparent padding). */
async function toServerIcon(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const fit = containFit(bitmap.width, bitmap.height, 64);
  if (!fit) throw new Error("That image is too large or empty");
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, fit.dx, fit.dy, fit.dw, fit.dh);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not convert image"))), "image/png"));
}

/** One row of the Minecraft multiplayer list, so the customer sees what the icon will look like. */
function ListRow({ label, name, motd, src }: { label: string; name: string; motd: string; src: string | null }) {
  const { t } = useT();
  return (
    <div>
      <div className="eyebrow mb-1.5">{label}</div>
      <div dir="ltr" className="flex items-center gap-3 rounded-lg border border-border-subtle bg-bg-inset p-2" data-testid="icon-list-preview">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded bg-bg-elevated">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" className="h-16 w-16 [image-rendering:pixelated]" />
          ) : (
            <span className="text-[10px] text-text-secondary">{t("panel.tools.icon.noIcon")}</span>
          )}
        </div>
        <div className="min-w-0 flex-1 font-mono text-sm leading-snug">
          <div className="truncate text-text-primary">{name}</div>
          <div className="truncate text-text-secondary">{motd}</div>
        </div>
      </div>
    </div>
  );
}

export function ServerIconTool({ serverId, iconUrl, onChanged, serverName = "My Server", motd = "A Minecraft Server" }: { serverId: string; iconUrl: string; onChanged: () => void; serverName?: string; motd?: string }) {
  const { t, lang } = useT();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const icon = useImageOk(iconUrl);
  const [removed, setRemoved] = useState(false);
  const [over, setOver] = useState(false);
  const [pending, setPending] = useState<{ blob: Blob; url: string } | null>(null);
  const missing = removed || !icon.ok;

  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.url); }, [pending]);

  async function prepare(file: File) {
    if (!file.type.startsWith("image/")) return toast("error", t("panel.tools.icon.dropImage"));
    try {
      const blob = await toServerIcon(file);
      setPending({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      toast("error", err instanceof Error ? localizeMessage(lang, err.message) : t("panel.tools.icon.readFail"));
    }
  }

  async function apply() {
    if (!pending) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("icon", new File([pending.blob], "server-icon.png", { type: "image/png" }));
      const res = await fetch(`/api/servers/${serverId}/icon`, { method: "POST", body: form });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t("panel.tools.uploadFailed"));
      setRemoved(false);
      setPending(null);
      toast("success", t("panel.tools.icon.updated"));
      onChanged();
    } catch (err) {
      toast("error", err instanceof Error ? localizeMessage(lang, err.message) : t("panel.tools.uploadFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <ToolHeader icon={<ImageIcon className="h-5 w-5" />} title={t("panel.tool.icon")}>
        {t("panel.tools.icon.sub")}
      </ToolHeader>
      <div
        className={cn("card space-y-5 p-4 transition sm:p-5", over && "ring-2 ring-accent-primary/60")}
        data-testid="icon-dropzone"
        onDragOver={(e: React.DragEvent) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={(e: React.DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
        }}
        onDrop={(e: React.DragEvent) => {
          e.preventDefault();
          setOver(false);
          const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith("image/")) ?? e.dataTransfer.files[0];
          if (f) void prepare(f);
        }}
      >
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex h-32 w-32 items-center justify-center rounded-2xl border border-border-subtle bg-bg-inset">
            {missing ? (
              <span className="px-2 text-center text-xs text-text-secondary">{t("panel.tools.icon.noIconYet")}</span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img ref={icon.ref} src={iconUrl} alt={t("panel.tools.icon.alt")} className="h-32 w-32 rounded-2xl [image-rendering:pixelated]" onError={icon.onError} />
            )}
          </div>
          <div className="space-y-2">
            <button className="btn-primary" disabled={busy} onClick={() => input.current?.click()}>
              <Upload className="h-4 w-4" /> {t("panel.tools.icon.choose")}
            </button>
            <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void prepare(f); e.target.value = ""; }} />
            {!missing && (
              <button
                className="btn-ghost block"
                onClick={async () => {
                  const r = await deleteFiles(serverId, ["/server-icon.png"]);
                  if (r.ok) {
                    setRemoved(true);
                    onChanged();
                    toast("success", t("panel.tools.icon.removed"));
                  } else toast("error", r.error);
                }}
              >
                <Trash2 className="h-4 w-4" /> {t("panel.tools.icon.remove")}
              </button>
            )}
            <p className="text-xs text-text-secondary">{t("panel.tools.icon.hint")}</p>
          </div>
        </div>
        <div className={cn("grid gap-3", pending && "md:grid-cols-2")}>
          <ListRow label={pending ? t("panel.tools.icon.now") : t("panel.tools.icon.how")} name={serverName} motd={motd} src={missing ? null : iconUrl} />
          {pending && (
            <div className="space-y-2">
              <ListRow label={t("panel.tools.icon.new")} name={serverName} motd={motd} src={pending.url} />
              <div className="flex gap-2">
                <button className="btn-primary btn-sm" disabled={busy} onClick={() => void apply()}>{busy ? t("panel.tools.icon.applying") : t("panel.tools.icon.apply")}</button>
                <button className="btn-ghost btn-sm" disabled={busy} onClick={() => setPending(null)}>{t("panel.tools.world.cancel")}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

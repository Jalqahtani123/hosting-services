"use client";

import { useState } from "react";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent } from "@dnd-kit/core";
import { Archive, Download, History, Lock, Plus, Trash2, Unlock, Loader2, UploadCloud } from "lucide-react";
import { useDndSensors, Draggable, Droppable } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { EmptyState, Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { RESTORE_CONFIRM_PHRASE, isRestorePhrase, restoreBlockReason } from "@/lib/dnd-helpers";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { backupCreate, backupDelete, backupRestore, backupToggleLock } from "@/actions/server";
import { cn, dateTime, formatBytes } from "@/lib/utils";
import type { CtrlBackup, CtrlServer } from "./types";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";

function BackupCard({ b }: { b: CtrlBackup }) {
  const { t, lang } = useT();
  return (
    <div className="flex items-center gap-3">
      <Archive className={cn("h-5 w-5 shrink-0", b.locked ? "text-status-pending" : "text-accent-fg")} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold text-text-primary"><bdi>{b.name}</bdi></div>
        <div className="text-xs text-text-secondary">
          {dateTime(b.createdAt, lang)} · <bdi dir="ltr">{formatBytes(b.sizeBytes)}</bdi> · {t(`panel.backups.st.${b.status}`) === `panel.backups.st.${b.status}` ? b.status.toLowerCase() : t(`panel.backups.st.${b.status}`)}
        </div>
      </div>
    </div>
  );
}

export function BackupsPanel({ server, backups, canBackups }: { server: CtrlServer; backups: CtrlBackup[]; canBackups: boolean }) {
  const { t, lang, rich } = useT();
  const sensors = useDndSensors();
  const { run, pending } = useAction();
  const [dragId, setDragId] = useState<string | null>(null);
  const confirm = useConfirm();
  const prompt = usePrompt();
  const used = backups.length;
  const toast = useToast();
  const [zipOver, setZipOver] = useState(false);
  const [pendingZip, setPendingZip] = useState<File | null>(null);
  const [typed, setTyped] = useState("");
  const [importing, setImporting] = useState(false);
  const blocked = restoreBlockReason({ canBackups, billingState: server.billingState, suspendedReason: server.suspendedReason, status: server.status, isExternal: server.isExternal });

  function onZipDrop(files: FileList) {
    const file = Array.from(files).find((f) => f.name.toLowerCase().endsWith(".zip"));
    if (blocked) return toast("error", localizeMessage(lang, blocked));
    if (!file) return toast("error", t("panel.backups.dropZip"));
    setTyped("");
    setPendingZip(file);
  }

  async function importZip(file: File) {
    setImporting(true);
    const form = new FormData();
    form.append("world", file);
    form.append("confirmed", "true"); // set only after the customer typed the confirmation phrase
    const res = await fetch(`/api/servers/${server.id}/world`, { method: "POST", body: form }).catch(() => null);
    setImporting(false);
    setPendingZip(null);
    if (res?.ok) toast("success", t("panel.backups.restoredFrom", { name: file.name }));
    else toast("error", ((await res?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? t("panel.backups.restoreFail"));
  }

  async function askRestore(b: CtrlBackup) {
    const yes = await confirm({
      title: t("panel.backups.restoreTitle"),
      body: <>{rich("panel.backups.restoreBody", { name: b.name })}</>,
      confirmLabel: t("panel.backups.restoreNow"),
    });
    if (yes) await run(() => backupRestore(server.id, b.id));
  }

  function onEnd(e: DragEndEvent) {
    setDragId(null);
    if (e.over?.id !== "restore-zone") return;
    const b = backups.find((x) => x.id === String(e.active.id));
    if (b && b.status === "READY") void askRestore(b);
  }

  return (
    <div className="space-y-6">
      {canBackups && (
        <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setDragId(String(e.active.id))} onDragEnd={onEnd}>
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="card card-pad">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-text-primary">{t("panel.backups.slots")}</h3>
                  <p className="text-xs text-text-secondary">
                    <bdi dir="ltr">{used} / {server.backupSlots}</bdi> {t("panel.backups.used")}
                  </p>
                </div>
                <button
                  className="btn-primary btn-sm"
                  disabled={pending || server.backupSlots === 0}
                  onClick={async () => {
                    const name = await prompt({ title: t("panel.backups.create"), label: t("panel.backups.name"), defaultValue: `${t("panel.backups.manual")} ${new Date().toISOString().slice(0, 10)}`, confirmLabel: t("panel.backups.create"), optional: true });
                    if (name !== null) void run(() => backupCreate(server.id, name));
                  }}
                >
                  {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} {t("panel.backups.create")}
                </button>
              </div>
              {used === 0 && server.backupSlots > 0 && (
                <div className="mb-3">
                  <EmptyState testId="empty-backups" icon={<Archive className="h-6 w-6" />} title={t("panel.backups.none")}>{t("panel.backups.noneBody")}</EmptyState>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: Math.max(server.backupSlots, used) }).map((_, i) => {
                  const b = backups[i];
                  if (!b)
                    return (
                      <div key={`empty-${i}`} className="flex h-[74px] items-center justify-center rounded-xl border border-dashed border-border-subtle text-xs text-text-secondary">
                        {t("panel.backups.empty", { n: i + 1 })}
                      </div>
                    );
                  return (
                    <div key={b.id} className={cn("rounded-xl border p-3", b.locked ? "border-status-pending/30 bg-status-pending/5" : "border-border-subtle bg-bg-elevated")}>
                      <Draggable id={b.id}>
                        <BackupCard b={b} />
                      </Draggable>
                      <div className="mt-2 flex gap-1">
                        <a className="btn-ghost btn-sm" href={`/api/servers/${server.id}/backups/${b.id}`} aria-disabled={b.status !== "READY"} aria-label={`${t("panel.backups.download")} ${b.name}`} title={t("panel.backups.download")}><Download className="h-3.5 w-3.5" /></a>
                        <button className="btn-ghost btn-sm" onClick={() => run(() => backupToggleLock(server.id, b.id))} title={b.locked ? t("panel.backups.unlock") : t("panel.backups.lock")} aria-label={`${b.locked ? t("panel.backups.unlock") : t("panel.backups.lock")} ${b.name}`}>
                          {b.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        </button>
                        <button className="btn-ghost btn-sm" onClick={() => b.status === "READY" && void askRestore(b)} title={t("panel.backups.restore")} aria-label={`${t("panel.backups.restore")} ${b.name}`}><History className="h-3.5 w-3.5" /></button>
                        <button className="btn-ghost btn-sm hover:!text-status-offline" disabled={b.locked} onClick={async () => (await confirm({ title: t("panel.backups.deleteTitle", { name: b.name }), body: t("panel.backups.deleteBody"), confirmLabel: t("panel.backups.deleteBtn") })) && run(() => backupDelete(server.id, b.id))} title={t("panel.fm.delete")} aria-label={`${t("panel.fm.delete")} ${b.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {server.backupSlots === 0 && <p className="mt-3 text-sm text-text-secondary">{t("panel.backups.noSlots")}</p>}
            </div>
            <div
              data-testid="world-slot"
              className={cn("rounded-2xl transition", zipOver && !blocked && " ring-2 ring-accent-primary/60", zipOver && blocked && "ring-2 ring-status-offline/60")}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                  e.preventDefault();
                  setZipOver(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setZipOver(false);
              }}
              onDrop={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                setZipOver(false);
                onZipDrop(e.dataTransfer.files);
              }}
            >
              <Droppable id="restore-zone" className="rounded-2xl" activeClassName="ring-4 ring-status-offline/60 bg-status-offline/10">
                <div className="flex h-full min-h-48 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-status-offline/40 p-6 text-center">
                  <History className="h-10 w-10 text-status-offline" />
                  <div className="mt-2 font-semibold text-text-primary">{t("panel.backups.restoreServer")}</div>
                  <p className="mt-1 text-xs text-text-secondary">{t("panel.backups.restoreHint")}</p>
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-text-secondary"><UploadCloud className="h-3.5 w-3.5 text-text-primary" /> {t("panel.backups.orDrop")}</p>
                  {blocked && <p className="mt-2 text-xs text-status-pending" role="status" data-testid="restore-blocked">{localizeMessage(lang, blocked)}</p>}
                </div>
              </Droppable>
            </div>
          </div>
          <Modal open={!!pendingZip} onClose={() => !importing && setPendingZip(null)} title={t("panel.backups.replaceTitle")}>
            <div className="space-y-4">
              <p className="text-sm text-text-secondary">
                {t("panel.backups.replaceBody1")} <strong dir="ltr" className="break-all text-text-primary">{pendingZip?.name}</strong>. {t("panel.backups.replaceBody2")}
              </p>
              <label className="block text-xs text-text-secondary">
                {t("ui.typePre")} <bdi dir="ltr" className="font-mono text-text-primary">{RESTORE_CONFIRM_PHRASE}</bdi> {t("ui.typePost")}
                <input className="input mt-1" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label={t("panel.backups.typeAria", { phrase: RESTORE_CONFIRM_PHRASE })} dir="ltr" data-testid="restore-confirm-input" />
              </label>
              <div className="flex justify-end gap-2">
                <button className="btn-ghost" disabled={importing} onClick={() => setPendingZip(null)}>{t("ui.cancel")}</button>
                <button className="btn-danger" disabled={importing || !isRestorePhrase(typed)} onClick={() => pendingZip && void importZip(pendingZip)} data-testid="restore-confirm-btn">
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t("panel.backups.replaceBtn")}
                </button>
              </div>
            </div>
          </Modal>
          <DragOverlay>{dragId && backups.find((b) => b.id === dragId) ? <div className="card p-3"><BackupCard b={backups.find((b) => b.id === dragId)!} /></div> : null}</DragOverlay>
        </DndContext>
      )}
    </div>
  );
}

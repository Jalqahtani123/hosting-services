"use client";

import { useState } from "react";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent } from "@dnd-kit/core";
import { Archive, CalendarClock, Download, History, Lock, Plus, Trash2, Unlock, Loader2, Save } from "lucide-react";
import { useDndSensors, Draggable, Droppable } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { Modal, Toggle, EmptyState } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { backupCreate, backupDelete, backupRestore, backupToggleLock, deleteTask, saveTask } from "@/actions/server";
import { CRON_PRESETS } from "@/lib/cron";
import { cn, dateTime, formatBytes } from "@/lib/utils";
import type { CtrlBackup, CtrlServer, CtrlTask } from "./types";

function BackupCard({ b }: { b: CtrlBackup }) {
  return (
    <div className="flex items-center gap-3">
      <Archive className={cn("h-5 w-5 shrink-0", b.locked ? "text-amber-400" : "text-brand")} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold text-white">{b.name}</div>
        <div className="text-xs text-zinc-400">
          {dateTime(b.createdAt)} · {formatBytes(b.sizeBytes)} · {b.status.toLowerCase()}
        </div>
      </div>
    </div>
  );
}

export function BackupsPanel({ server, backups, tasks, canBackups, canSettings, showSchedules = true }: { server: CtrlServer; backups: CtrlBackup[]; tasks: CtrlTask[]; canBackups: boolean; canSettings: boolean; showSchedules?: boolean }) {
  const sensors = useDndSensors();
  const { run, pending } = useAction();
  const [dragId, setDragId] = useState<string | null>(null);
  const confirm = useConfirm();
  const used = backups.length;

  async function askRestore(b: CtrlBackup) {
    const yes = await confirm({
      title: "Restore backup?",
      body: <>This replaces <strong>all current server files</strong> with “{b.name}”. Anything not in the backup is lost.</>,
      confirmLabel: "Restore now",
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
                  <h3 className="text-lg font-bold text-white">Backup slots</h3>
                  <p className="text-xs text-zinc-400">
                    {used} / {server.backupSlots} used · the oldest unlocked backup rotates out when slots are full
                  </p>
                </div>
                <button
                  className="btn-primary btn-sm"
                  disabled={pending || server.backupSlots === 0}
                  onClick={() => {
                    const name = prompt("Backup name", `Manual ${new Date().toLocaleDateString("en-GB")}`);
                    if (name !== null) void run(() => backupCreate(server.id, name));
                  }}
                >
                  {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Create backup
                </button>
              </div>
              {used === 0 && server.backupSlots > 0 && (
                <div className="mb-3">
                  <EmptyState testId="empty-backups" icon={<Archive className="h-6 w-6" />} title="No backups yet">A backup is a full copy of your server. Create one before big changes so you can roll back in one click.</EmptyState>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: Math.max(server.backupSlots, used) }).map((_, i) => {
                  const b = backups[i];
                  if (!b)
                    return (
                      <div key={`empty-${i}`} className="flex h-[74px] items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-zinc-600">
                        Empty slot {i + 1}
                      </div>
                    );
                  return (
                    <div key={b.id} className={cn("rounded-xl border p-3", b.locked ? "border-amber-500/30 bg-amber-500/5" : "border-white/10 bg-white/5")}>
                      <Draggable id={b.id}>
                        <BackupCard b={b} />
                      </Draggable>
                      <div className="mt-2 flex gap-1">
                        <a className="btn-ghost btn-sm" href={`/api/servers/${server.id}/backups/${b.id}`} aria-disabled={b.status !== "READY"}><Download className="h-3.5 w-3.5" /></a>
                        <button className="btn-ghost btn-sm" onClick={() => run(() => backupToggleLock(server.id, b.id))} title={b.locked ? "Unlock" : "Lock"}>
                          {b.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        </button>
                        <button className="btn-ghost btn-sm" onClick={() => b.status === "READY" && void askRestore(b)} title="Restore"><History className="h-3.5 w-3.5" /></button>
                        <button className="btn-ghost btn-sm hover:!text-red-300" disabled={b.locked} onClick={async () => (await confirm({ title: `Delete ${b.name}?`, body: "This backup is removed permanently.", confirmLabel: "Delete backup" })) && run(() => backupDelete(server.id, b.id))} title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {server.backupSlots === 0 && <p className="mt-3 text-sm text-zinc-400">Your plan has no backup slots. Add the Extra Backups add-on to enable them.</p>}
            </div>
            <Droppable id="restore-zone" className="rounded-2xl" activeClassName="ring-4 ring-red-500/60 bg-red-500/10">
              <div className="flex h-full min-h-48 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-red-500/40 p-6 text-center">
                <History className="h-10 w-10 text-red-400" />
                <div className="mt-2 font-bold text-white">Restore Server</div>
                <p className="mt-1 text-xs text-zinc-400">Drag a backup snapshot here to roll the server back to it. The server is stopped, files are replaced, then it restarts.</p>
              </div>
            </Droppable>
          </div>
          <DragOverlay>{dragId && backups.find((b) => b.id === dragId) ? <div className="card p-3 shadow-2xl"><BackupCard b={backups.find((b) => b.id === dragId)!} /></div> : null}</DragOverlay>
        </DndContext>
      )}
      {canSettings && showSchedules && <Schedules serverId={server.id} tasks={tasks} />}
    </div>
  );
}

type Draft = { id?: string; name: string; cron: string; action: string; payload: string; enabled: boolean };

export function Schedules({ serverId, tasks }: { serverId: string; tasks: CtrlTask[] }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  return (
    <div className="card card-pad">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-bold text-white"><CalendarClock className="h-5 w-5 text-brand" /> Schedules</h3>
          <p className="text-xs text-zinc-400">Scheduled restarts, backups and automated commands. Times are in Qatar time (UTC+3).</p>
        </div>
        <button className="btn-primary btn-sm" onClick={() => setDraft({ name: "Daily restart", cron: "0 5 * * *", action: "RESTART", payload: "", enabled: true })}>
          <Plus className="h-3.5 w-3.5" /> New schedule
        </button>
      </div>
      {tasks.length === 0 ? (
        <EmptyState title="No schedules yet">Automate restarts, backups or broadcast messages.</EmptyState>
      ) : (
        <table className="data-table">
          <thead><tr><th>Name</th><th>When</th><th>Action</th><th>Last run</th><th>Next run</th><th /></tr></thead>
          <tbody>
            {tasks.filter((t) => !t.parentId).map((t) => (
              <tr key={t.id} className={cn(!t.enabled && "opacity-50")}>
                <td className="font-medium text-white">{t.name}</td>
                <td className="font-mono text-xs">{t.cron}</td>
                <td><span className="badge bg-white/10">{t.action}</span>{t.payload && <span className="ml-2 font-mono text-xs text-zinc-400">{t.payload.split("\n")[0]}</span>}</td>
                <td className="text-xs text-zinc-400">{t.lastRunAt ? `${dateTime(t.lastRunAt)} · ${t.lastResult}` : "never"}</td>
                <td className="text-xs text-zinc-400">{t.enabled ? dateTime(t.nextRun) : "paused"}</td>
                <td className="text-right">
                  <button className="btn-ghost btn-sm" onClick={() => setDraft({ id: t.id, name: t.name, cron: t.cron, action: t.action, payload: t.payload ?? "", enabled: t.enabled })}>Edit</button>
                  <button className="btn-ghost btn-sm ml-1 hover:!text-red-300" onClick={async () => (await confirm({ title: `Delete schedule “${t.name}”?`, confirmLabel: "Delete schedule" })) && run(() => deleteTask(serverId, t.id))}><Trash2 className="h-3.5 w-3.5" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? "Edit schedule" : "New schedule"}>
        {draft && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await run(() => saveTask(serverId, { ...draft, action: draft.action as "RESTART", payload: draft.payload || undefined }));
              if (res.ok) setDraft(null);
            }}
          >
            <label className="block"><span className="label">Name</span><input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
            <div>
              <span className="label">Cron expression (minute hour day month weekday) — Qatar time</span>
              <input className="input font-mono" value={draft.cron} onChange={(e) => setDraft({ ...draft, cron: e.target.value })} required />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CRON_PRESETS.map((p) => (
                  <button type="button" key={p.cron} onClick={() => setDraft({ ...draft, cron: p.cron })} className="rounded-full border border-white/10 px-2 py-0.5 text-xs text-zinc-300 hover:border-brand">{p.label}</button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="label">Action</span>
              <select className="input" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>
                {["RESTART", "START", "STOP", "BACKUP", "COMMAND"].map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
            {draft.action === "COMMAND" && (
              <label className="block">
                <span className="label">Commands (one per line)</span>
                <textarea className="input min-h-24 font-mono text-xs" value={draft.payload} onChange={(e) => setDraft({ ...draft, payload: e.target.value })} placeholder={"say Server restarting in 5 minutes!\nsave-all"} />
              </label>
            )}
            <Toggle checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} label="Enabled" />
            <button className="btn-primary w-full" disabled={pending}><Save className="h-4 w-4" /> Save schedule</button>
          </form>
        )}
      </Modal>
    </div>
  );
}

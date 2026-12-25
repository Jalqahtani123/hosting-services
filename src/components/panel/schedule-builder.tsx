"use client";

import { useEffect, useMemo, useState } from "react";
import { BellRing, CalendarClock, Clock, Loader2, Pause, Pencil, Play, Plus, Save, Trash2 } from "lucide-react";
import { Modal, Toggle, EmptyState } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { deleteTask, saveTask } from "@/actions/server";
import { saveScheduleBuilder } from "@/actions/advanced";
import { buildCron, describeCron, specFromCron, type ScheduleSpec } from "@/lib/schedule-builder";
import { isValidCron, nextRun, QATAR_OFFSET_MINUTES } from "@/lib/cron";
import { cn, dateTime } from "@/lib/utils";
import type { CtrlTask } from "../server/types";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ACTIONS = [
  { id: "RESTART", label: "Restart server", hint: "Clears lag build-up, most servers restart once a day." },
  { id: "BACKUP", label: "Take a backup", hint: "Saves a copy of the whole server you can restore later." },
  { id: "SAVE", label: "Save the world", hint: "Runs save-all so progress is written to disk." },
  { id: "COMMAND", label: "Run commands", hint: "Anything you would type in the console, one per line." },
  { id: "START", label: "Start server", hint: "Turn the server on." },
  { id: "STOP", label: "Stop server", hint: "Turn the server off (e.g. overnight)." },
] as const;
type ActionId = (typeof ACTIONS)[number]["id"];
const WARNINGS = [15, 10, 5, 1];

type Draft = {
  id?: string;
  name: string;
  mode: "daily" | "weekly" | "every" | "cron";
  time: string;
  days: number[];
  hours: number;
  cron: string;
  action: ActionId;
  commands: string;
  warnings: number[];
  warn10s: boolean;
  enabled: boolean;
};

const blank = (): Draft => ({ name: "Nightly restart", mode: "daily", time: "05:00", days: [5], hours: 6, cron: "0 5 * * *", action: "RESTART", commands: "", warnings: [5, 1], warn10s: true, enabled: true });

function specOf(d: Draft): ScheduleSpec | null {
  if (d.mode === "daily") return { kind: "daily", time: d.time };
  if (d.mode === "weekly") return { kind: "weekly", time: d.time, days: d.days };
  if (d.mode === "every") return { kind: "every", hours: d.hours };
  return null;
}

function countdown(to: Date | null, now: number | null) {
  if (!to || now === null) return "-";
  const s = Math.max(0, Math.round((to.getTime() - now) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

/** Ticking clock that starts after hydration (server and first client render agree: null). */
function useNow(ms = 1000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function draftFromTask(t: CtrlTask, children: CtrlTask[]): Draft {
  const spec = specFromCron(t.cron);
  const action: ActionId = t.action === "COMMAND" && t.payload === "save-all" ? "SAVE" : (t.action as ActionId);
  let warn10s = false;
  try {
    warn10s = !!(t.payload && t.action === "RESTART" && JSON.parse(t.payload).warn10s);
  } catch {}
  const warnings = children.map((c) => Number(c.name.match(/- (\d+) min warning$/)?.[1])).filter((n) => WARNINGS.includes(n));
  return {
    ...blank(),
    id: t.id,
    name: t.name,
    mode: spec?.kind ?? "cron",
    time: spec && spec.kind !== "every" ? spec.time : "05:00",
    days: spec?.kind === "weekly" ? spec.days : [5],
    hours: spec?.kind === "every" ? spec.hours : 6,
    cron: t.cron,
    action,
    commands: action === "COMMAND" ? (t.payload ?? "") : "",
    warnings,
    warn10s,
    enabled: t.enabled,
  };
}

export function ScheduleBuilder({ serverId, tasks, canEdit }: { serverId: string; tasks: CtrlTask[]; canEdit: boolean }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const now = useNow();
  const parents = tasks.filter((t) => !t.parentId);
  const childrenOf = (id: string) => tasks.filter((t) => t.parentId === id);
  const qatarNow = now === null ? "--:--:--" : new Date(now + QATAR_OFFSET_MINUTES * 60_000).toISOString().slice(11, 19);

  const preview = useMemo(() => {
    if (!draft) return null;
    try {
      const spec = specOf(draft);
      const cron = spec ? buildCron(spec) : draft.cron.trim();
      if (!isValidCron(cron)) return { error: "That cron expression is not valid" };
      return { cron, text: describeCron(cron), next: nextRun(cron, new Date(), QATAR_OFFSET_MINUTES) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Invalid schedule" };
    }
  }, [draft]);

  const save = async () => {
    if (!draft) return;
    const res =
      draft.mode === "cron"
        ? await run(() =>
            saveTask(serverId, {
              id: draft.id,
              name: draft.name,
              cron: draft.cron,
              action: (draft.action === "SAVE" ? "COMMAND" : draft.action) as "RESTART",
              payload: draft.action === "SAVE" ? "save-all" : draft.action === "COMMAND" ? draft.commands : undefined,
              enabled: draft.enabled,
            }),
          )
        : await run(() =>
            saveScheduleBuilder(serverId, {
              id: draft.id,
              name: draft.name,
              spec: specOf(draft)!,
              action: draft.action,
              commands: draft.commands,
              warnings: draft.warnings,
              warn10s: draft.warn10s,
              enabled: draft.enabled,
            }),
          );
    if (res.ok) setDraft(null);
  };

  const warnable = draft && ["RESTART", "STOP", "BACKUP"].includes(draft.action);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-surface px-4 py-3">
        <div className="flex items-center gap-2 text-sm text-text-secondary">
          <Clock className="h-4 w-4 text-accent-primary" /> Doha time now <span className="font-mono text-base font-semibold tabular-nums text-text-primary" data-testid="qatar-clock">{qatarNow}</span>
        </div>
        {canEdit && (
          <button className="btn-primary btn-sm" onClick={() => setDraft(blank())} data-testid="new-schedule">
            <Plus className="h-3.5 w-3.5" /> New schedule
          </button>
        )}
      </div>

      {parents.length === 0 ? (
        <EmptyState icon={<CalendarClock className="h-6 w-6" />} title="No schedules yet">A nightly restart keeps the server running smoothly.</EmptyState>
      ) : (
        <div className="grid gap-3 md:grid-cols-2" data-testid="schedule-list">
          {parents.map((t) => {
            const kids = childrenOf(t.id);
            const next = t.nextRun ? new Date(t.nextRun) : null;
            return (
              <div key={t.id} className={cn("rounded-2xl border border-border-subtle bg-bg-surface p-4", !t.enabled && "opacity-60")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-text-primary">{t.name}</div>
                    <div className="text-sm text-text-secondary">{describeCron(t.cron)}</div>
                  </div>
                  <span className="badge shrink-0 bg-bg-elevated">{t.action === "COMMAND" && t.payload === "save-all" ? "SAVE" : t.action}</span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {t.enabled ? (
                    <span className="rounded-full bg-accent-muted px-2 py-0.5 text-accent-primary tabular-nums">Next in {countdown(next, now)}</span>
                  ) : (
                    <span className="rounded-full bg-bg-elevated px-2 py-0.5 text-text-secondary">Paused</span>
                  )}
                  {kids.map((k) => (
                    <span key={k.id} className="inline-flex items-center gap-1 rounded-full bg-status-pending/10 px-2 py-0.5 text-status-pending">
                      <BellRing className="h-3 w-3" /> {k.name.match(/(\d+) min warning$/)?.[1] ?? "?"} min
                    </span>
                  ))}
                  {t.lastRunAt && <span className="text-text-secondary">Last: {dateTime(t.lastRunAt)} · {t.lastResult}</span>}
                </div>
                {canEdit && (
                  <div className="mt-3 flex gap-1">
                    <button className="btn-ghost btn-sm" onClick={() => setDraft(draftFromTask(t, kids))}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                    <button
                      className="btn-ghost btn-sm"
                      disabled={pending}
                      onClick={() => {
                        const d = draftFromTask(t, kids);
                        d.enabled = !t.enabled;
                        if (d.mode === "cron") void run(() => saveTask(serverId, { id: t.id, name: t.name, cron: t.cron, action: t.action as "RESTART", payload: t.payload ?? undefined, enabled: d.enabled }));
                        else void run(() => saveScheduleBuilder(serverId, { id: d.id, name: d.name, spec: specOf(d)!, action: d.action, commands: d.commands, warnings: d.warnings, warn10s: d.warn10s, enabled: d.enabled }));
                      }}
                    >
                      {t.enabled ? <><Pause className="h-3.5 w-3.5" /> Pause</> : <><Play className="h-3.5 w-3.5" /> Resume</>}
                    </button>
                    <button className="btn-ghost btn-sm coarse:min-w-11 hover:!text-status-offline" onClick={async () => (await confirm({ title: `Delete "${t.name}"?`, confirmLabel: "Delete schedule" })) && run(() => deleteTask(serverId, t.id))} aria-label={`Delete schedule ${t.name}`} title="Delete schedule"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? "Edit schedule" : "New schedule"} wide>
        {draft && (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="block"><span className="label">Name</span><input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required maxLength={60} /></label>

            <div>
              <span className="label">1 · What should happen?</span>
              <div className="grid gap-2 sm:grid-cols-3">
                {ACTIONS.map((a) => (
                  <button type="button" key={a.id} onClick={() => setDraft({ ...draft, action: a.id })} className={cn("rounded-xl border p-3 text-start text-sm transition", draft.action === a.id ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary hover:border-border-strong")}>
                    <div className="font-semibold">{a.label}</div>
                    <div className="text-xs text-text-secondary">{a.hint}</div>
                  </button>
                ))}
              </div>
              {draft.action === "COMMAND" && (
                <textarea className="input mt-2 min-h-20 font-mono text-xs" value={draft.commands} onChange={(e) => setDraft({ ...draft, commands: e.target.value })} placeholder={"say Vote for us at example.com!\ntime set day"} />
              )}
            </div>

            <div>
              <span className="label">2 · When? (Doha / Qatar time)</span>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {([["daily", "Every day"], ["weekly", "Specific days"], ["every", "Every few hours"], ["cron", "Advanced (cron)"]] as const).map(([m, l]) => (
                  <button type="button" key={m} onClick={() => setDraft({ ...draft, mode: m })} className={cn("rounded-full border px-3 py-1 text-sm coarse:min-h-11 coarse:min-w-11", draft.mode === m ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary")}>{l}</button>
                ))}
              </div>
              {(draft.mode === "daily" || draft.mode === "weekly") && (
                <div className="flex flex-wrap items-center gap-3">
                  <input type="time" className="input w-36 font-mono" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} aria-label="Time" />
                  {draft.mode === "weekly" &&
                    DAYS.map((d, i) => (
                      <button type="button" key={d} onClick={() => setDraft({ ...draft, days: draft.days.includes(i) ? draft.days.filter((x) => x !== i) : [...draft.days, i] })} className={cn("h-9 w-11 coarse:h-11 rounded-lg border text-sm", draft.days.includes(i) ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary")}>{d}</button>
                    ))}
                </div>
              )}
              {draft.mode === "every" && (
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 6, 8, 12].map((h) => (
                    <button type="button" key={h} onClick={() => setDraft({ ...draft, hours: h })} className={cn("rounded-lg border px-3 py-1.5 text-sm coarse:min-h-11 coarse:min-w-11", draft.hours === h ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary")}>{h === 1 ? "Hourly" : `${h} h`}</button>
                  ))}
                </div>
              )}
              {draft.mode === "cron" && <input className="input font-mono" value={draft.cron} onChange={(e) => setDraft({ ...draft, cron: e.target.value })} placeholder="0 5 * * *" aria-label="Cron expression" />}
            </div>

            {warnable && draft.mode !== "cron" && (
              <div>
                <span className="label">3 · Warn players first</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {WARNINGS.map((m) => (
                    <button type="button" key={m} onClick={() => setDraft({ ...draft, warnings: draft.warnings.includes(m) ? draft.warnings.filter((x) => x !== m) : [...draft.warnings, m] })} className={cn("inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm coarse:min-h-11 coarse:min-w-11", draft.warnings.includes(m) ? "border-status-pending/60 bg-status-pending/10 text-status-pending" : "border-border-subtle text-text-secondary")}>
                      <BellRing className="h-3.5 w-3.5" /> {m} min
                    </button>
                  ))}
                  {draft.action === "RESTART" && (
                    <span className="ms-2"><Toggle checked={draft.warn10s} onChange={(v) => setDraft({ ...draft, warn10s: v })} label="10-second final countdown" /></span>
                  )}
                </div>
                <p className="mt-1 text-xs text-text-secondary">Players see “⚠ Server {draft.action === "RESTART" ? "restarting" : draft.action === "STOP" ? "shutting down" : "backing up"} in 5 minutes!” in chat.</p>
              </div>
            )}

            <div className="rounded-xl border border-border-subtle bg-bg-elevated p-3 text-sm" data-testid="schedule-preview">
              {preview && "error" in preview ? (
                <span className="text-status-pending">{preview.error}</span>
              ) : preview ? (
                <>
                  <div className="text-text-primary">{preview.text}</div>
                  <div className="text-xs text-text-secondary tabular-nums">Next run {preview.next ? `${dateTime(preview.next.toISOString())} · in ${countdown(preview.next, now)}` : "-"} · <span className="font-mono">{preview.cron}</span></div>
                </>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Toggle checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} label="Enabled" />
              <button className="btn-primary" disabled={pending || !!(preview && "error" in preview)}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save schedule
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

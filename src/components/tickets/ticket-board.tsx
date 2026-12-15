"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { Archive, Coins, Flame, Info } from "lucide-react";
import { useDndSensors, Draggable, Droppable } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { TimeAgo } from "@/components/time-ago";
import { moveTicketToColumn } from "@/actions/admin/ticket-board";
import { BOARD_COLUMNS, columnOf, isDroppable, moveFor, type BoardColumn } from "@/lib/ticket-board";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { DeskTicket } from "./ticket-desk";

const META: Record<BoardColumn, { label: string; hint: string }> = {
  OPEN: { label: "Open", hint: "Status open · normal priority" },
  URGENT: { label: "Urgent", hint: "Priority urgent" },
  TOPUP: { label: "Top-up", hint: "Filter column: uncredited top-up requests" },
  HOLD: { label: "Hold", hint: "Filter column: world-backup holds" },
  RESOLVED: { label: "Resolved", hint: "Status resolved" },
};

/** Drag-and-drop triage board. TOP-UP and HOLD are category filter columns — tickets cannot be dropped there. */
export function TicketBoard({ tickets, currency, canReply, basePath }: { tickets: DeskTicket[]; currency: string; canReply: boolean; basePath: string }) {
  const router = useRouter();
  const sensors = useDndSensors();
  const { run } = useAction();
  const toast = useToast();
  const [local, setLocal] = useState<Record<number, Partial<Pick<DeskTicket, "status" | "priority">>>>({});
  const [dragId, setDragId] = useState<number | null>(null);

  useEffect(() => setLocal({}), [tickets]);
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [router]);

  const view = useMemo(() => tickets.map((t) => ({ ...t, ...(local[t.id] ?? {}) })), [tickets, local]);
  const byCol = useMemo(() => {
    const m: Record<BoardColumn, DeskTicket[]> = { OPEN: [], URGENT: [], TOPUP: [], HOLD: [], RESOLVED: [] };
    for (const t of view) {
      const c = columnOf(t);
      if (c) m[c].push(t);
    }
    return m;
  }, [view]);
  const dragged = dragId ? view.find((t) => t.id === dragId) : null;

  async function onEnd(e: DragEndEvent) {
    setDragId(null);
    if (!e.over) return;
    const id = Number(String(e.active.id).replace("ticket:", ""));
    const col = String(e.over.id).replace("col:", "") as BoardColumn;
    if (!(BOARD_COLUMNS as readonly string[]).includes(col)) return;
    if (!isDroppable(col)) {
      toast("error", "TOP-UP and HOLD are filter columns — tickets can't be dropped there.");
      return;
    }
    const t = view.find((x) => x.id === id);
    const move = moveFor(col);
    if (!t || !move || columnOf(t) === col) return;
    setLocal((l) => ({ ...l, [id]: { ...(move.status ? { status: move.status } : {}), ...(move.priority ? { priority: move.priority } : {}) } }));
    const r = await run(() => moveTicketToColumn(id, col));
    if (!r.ok) setLocal((l) => {
      const n = { ...l };
      delete n[id];
      return n;
    });
  }

  return (
    <div className="space-y-3" data-testid="ticket-board">
      <p className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-300">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
        <span>Drag a card to <b>Open</b> (status open, normal priority), <b>Urgent</b> (priority urgent) or <b>Resolved</b>. <b>Top-up</b> and <b>Hold</b> are category filter columns: they show tickets by type and can&apos;t receive drops. {canReply ? "" : "You have read-only access — moving tickets needs the reply permission."}</span>
      </p>
      <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e: DragStartEvent) => setDragId(Number(String(e.active.id).replace("ticket:", "")))} onDragEnd={onEnd} onDragCancel={() => setDragId(null)}>
        <div className="grid gap-3 overflow-x-auto pb-2 md:grid-cols-5">
          {BOARD_COLUMNS.map((col) => {
            const droppable = isDroppable(col);
            return (
              <Droppable key={col} id={`col:${col}`} className={cn("flex min-h-64 min-w-60 flex-col rounded-2xl border bg-zinc-950/50 p-2 md:min-w-0", droppable ? "border-white/10" : "border-dashed border-white/10")} activeClassName={droppable ? "ring-2 ring-brand/60 bg-brand/5" : "ring-2 ring-red-500/50"}>
                <div data-testid={`ticket-column-${col.toLowerCase()}`} className="flex flex-1 flex-col gap-2">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-300">{META[col].label}</h3>
                    <span className="badge bg-white/10 tabular-nums">{byCol[col].length}</span>
                  </div>
                  <p className="px-1 text-[11px] text-zinc-500">{META[col].hint}</p>
                  {byCol[col].map((t) => (
                    <Card key={t.id} t={t} currency={currency} draggable={canReply} basePath={basePath} />
                  ))}
                  {!byCol[col].length && <p className="py-4 text-center text-xs text-zinc-600">{droppable ? "Drop tickets here" : "Nothing here"}</p>}
                </div>
              </Droppable>
            );
          })}
        </div>
        <DragOverlay>{dragged ? <div className="rounded-xl border border-brand bg-zinc-900 px-3 py-2 text-sm font-semibold text-white shadow-xl">#{dragged.id} {dragged.subject}</div> : null}</DragOverlay>
      </DndContext>
    </div>
  );
}

function CardBody({ t, currency, basePath }: { t: DeskTicket; currency: string; basePath: string }) {
  return (
    <Link href={`${basePath}?ticket=${t.id}`} className="block min-w-0 rounded-xl border border-white/10 bg-zinc-900 p-2.5 hover:border-brand/50" data-testid={`ticket-card-${t.id}`}>
      <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
        {t.priority === "URGENT" && <Flame className="h-3.5 w-3.5 shrink-0 text-red-400" aria-label="Urgent" />}
        <span className="truncate">#{t.id} {t.subject}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
        {t.category === "TOPUP" && <span className="badge bg-amber-500/15 text-amber-300"><Coins className="h-3 w-3" />{t.topUpAmount ? formatMoney(t.topUpAmount, currency) : "Top-up"}</span>}
        {t.category === "WORLD_BACKUP" && <span className="badge bg-red-500/15 text-red-300"><Archive className="h-3 w-3" />World hold</span>}
        <span className="truncate">{t.user.name ?? t.user.email}</span>
        <span className="ms-auto shrink-0"><TimeAgo date={t.updatedAt} /></span>
      </div>
    </Link>
  );
}

function Card({ t, currency, draggable, basePath }: { t: DeskTicket; currency: string; draggable: boolean; basePath: string }) {
  if (!draggable) return <CardBody t={t} currency={currency} basePath={basePath} />;
  return (
    <Draggable id={`ticket:${t.id}`} handle>
      <CardBody t={t} currency={currency} basePath={basePath} />
    </Draggable>
  );
}

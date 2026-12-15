"use client";

import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DndContext, DragOverlay, closestCorners, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { ChevronDown, FolderPlus, Pencil, Plus, Rocket, Trash2, Wallet, Ticket, Terminal, Gauge, Send, Users } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle, Droppable, findContainer, moveBetween, type Columns } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { EmptyState, ProgressBar } from "@/components/ui/primitives";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status";
import { TopUpModal, type TopUpConfig } from "@/components/wallet/topup-modal";
import { useConsole, LEVEL_CLASS } from "@/components/server/hooks";
import { createGroup, deleteGroup, saveDashboardLayout, saveServerBoard, updateGroup } from "@/actions/dashboard";
import { formatMoney } from "@/lib/money";
import { cn, dateTime } from "@/lib/utils";
import { ServerCard } from "./server-card";
import type { DashGroup, DashNotice, DashServer, DashTicket, DashTx } from "./types";
import { NoticeList } from "./notices";

const UNGROUPED = "ungrouped";

/** Groups only collide with groups; servers only with servers / group drop zones. */
const boardCollision: CollisionDetection = (args) => {
  const draggingGroup = String(args.active.id).startsWith("grp:");
  return closestCorners({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith("grp:") === draggingGroup),
  });
};

type Props = {
  notices: DashNotice[];
  servers: DashServer[];
  shared: DashServer[];
  groups: DashGroup[];
  layout: string[];
  balance: number;
  transactions: DashTx[];
  tickets: DashTicket[];
  settings: { currency: string; domainSuffix: string; topUp: TopUpConfig };
};

export function DashboardBoard(props: Props) {
  const { settings } = props;
  const sensors = useDndSensors();
  const toast = useToast();
  const { run } = useAction();
  const prompt = usePrompt();
  const confirm = useConfirm();

  /* ───── widgets ───── */
  const [widgets, setWidgets] = useState(props.layout);
  function onWidgetEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(widgets, widgets.indexOf(String(e.active.id)), widgets.indexOf(String(e.over.id)));
    setWidgets(next);
    void saveDashboardLayout(next);
  }

  /* ───── server groups ───── */
  const byId = useMemo(() => Object.fromEntries(props.servers.map((s) => [s.id, s])), [props.servers]);
  const [groups, setGroups] = useState(props.groups);
  const [cols, setCols] = useState<Columns>(() => {
    const c: Columns = { [UNGROUPED]: [] };
    for (const g of props.groups) c[g.id] = [];
    for (const s of props.servers) (c[s.groupId && c[s.groupId] ? s.groupId : UNGROUPED] ??= []).push(s.id);
    return c;
  });
  const [activeServer, setActiveServer] = useState<string | null>(null);

  function persist(next: Columns, order = groups.map((g) => g.id)) {
    void saveServerBoard(
      Object.entries(next).map(([k, ids]) => ({ groupId: k === UNGROUPED ? null : k, serverIds: ids })),
      order,
    ).then((r) => !r.ok && toast("error", r.error));
  }

  function onStart(e: DragStartEvent) {
    if (String(e.active.id).startsWith("srv:")) setActiveServer(String(e.active.id).slice(4));
  }
  function onOver(e: DragOverEvent) {
    const a = String(e.active.id);
    if (!a.startsWith("srv:") || !e.over) return;
    const overId = String(e.over.id).replace(/^(srv:|col:)/, "");
    setCols((c) => moveBetween(c, a.slice(4), overId));
  }
  function onEnd(e: DragEndEvent) {
    const a = String(e.active.id);
    setActiveServer(null);
    if (!e.over) return;
    if (a.startsWith("grp:")) {
      const ids = groups.map((g) => g.id);
      const from = ids.indexOf(a.slice(4));
      const to = ids.indexOf(String(e.over.id).slice(4));
      if (from < 0 || to < 0 || from === to) return;
      const next = arrayMove(groups, from, to);
      setGroups(next);
      persist(cols, next.map((g) => g.id));
      return;
    }
    const id = a.slice(4);
    const overId = String(e.over.id).replace(/^(srv:|col:)/, "");
    const container = findContainer(cols, id);
    let next = cols;
    if (container && container === findContainer(cols, overId)) {
      const items = cols[container];
      const oi = items.indexOf(overId);
      if (oi >= 0 && oi !== items.indexOf(id)) next = { ...cols, [container]: arrayMove(items, items.indexOf(id), oi) };
    }
    setCols(next);
    persist(next);
  }

  async function addGroup() {
    const name = await prompt({ title: "New group", label: "Group name", defaultValue: "New group", confirmLabel: "Create group" });
    if (!name) return;
    const res = await run(() => createGroup(name), { refresh: false });
    if (res.ok && res.data) {
      setGroups((g) => [...g, { id: res.data!.id, name, color: "#6366f1", collapsed: false }]);
      setCols((c) => ({ ...c, [res.data!.id]: [] }));
    }
  }

  function toggleCollapse(g: DashGroup) {
    setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, collapsed: !x.collapsed } : x)));
    void updateGroup(g.id, { collapsed: !g.collapsed });
  }

  async function rename(g: DashGroup) {
    const name = await prompt({ title: "Rename group", label: "Group name", defaultValue: g.name, confirmLabel: "Rename" });
    if (!name) return;
    setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, name } : x)));
    await run(() => updateGroup(g.id, { name }), { refresh: false, success: "Group renamed" });
  }

  async function remove(g: DashGroup) {
    if (!(await confirm({ title: `Delete group “${g.name}”?`, body: "Its servers move to Ungrouped. No server is deleted.", confirmLabel: "Delete group" }))) return;
    await run(() => deleteGroup(g.id), { refresh: false, success: "Group deleted" });
    setGroups((gs) => gs.filter((x) => x.id !== g.id));
    setCols((c) => {
      const { [g.id]: moved, ...rest } = c;
      return { ...rest, [UNGROUPED]: [...rest[UNGROUPED], ...(moved ?? [])] };
    });
  }

  function renderColumn(id: string, title: string, color: string, collapsed: boolean, group?: DashGroup, handle?: React.ReactNode) {
    const ids = cols[id] ?? [];
    return (
      <div className="rounded-2xl border border-white/10 bg-zinc-950/40">
        <div className="flex items-center gap-2 border-b border-white/5 px-3 py-2.5">
          {handle}
          <span className="h-3 w-3 rounded-full" style={{ background: color }} />
          <button onClick={() => group && toggleCollapse(group)} className="flex flex-1 items-center gap-2 text-left font-semibold text-white">
            {title}
            <span className="text-xs font-normal text-zinc-500">{ids.length}</span>
            {group && <ChevronDown className={cn("h-4 w-4 text-zinc-500 transition", collapsed && "-rotate-90")} />}
          </button>
          {group && (
            <>
              <input
                type="color"
                value={group.color}
                onChange={(e) => {
                  const color = e.target.value;
                  setGroups((gs) => gs.map((x) => (x.id === group.id ? { ...x, color } : x)));
                }}
                onBlur={(e) => void updateGroup(group.id, { color: e.target.value })}
                className="h-6 w-6 cursor-pointer rounded bg-transparent"
                title="Group color"
              />
              <button onClick={() => rename(group)} className="rounded p-1 text-zinc-500 hover:text-white" aria-label="Rename group"><Pencil className="h-3.5 w-3.5" /></button>
              <button onClick={() => remove(group)} className="rounded p-1 text-zinc-500 hover:text-red-400" aria-label="Delete group"><Trash2 className="h-3.5 w-3.5" /></button>
            </>
          )}
        </div>
        {!collapsed && (
          <Droppable id={`col:${id}`} className="min-h-20 rounded-b-2xl p-3 transition">
            <SortableContext items={ids.map((x) => `srv:${x}`)} strategy={verticalListSortingStrategy}>
              <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {ids.map((sid) =>
                  byId[sid] ? (
                    <SortableItem key={sid} id={`srv:${sid}`}>
                      {(h) => <ServerCard server={byId[sid]} domainSuffix={settings.domainSuffix} handle={<DragHandle {...h} className="mt-0.5" />} />}
                    </SortableItem>
                  ) : null,
                )}
              </div>
            </SortableContext>
            {ids.length === 0 && <p className="py-4 text-center text-xs text-zinc-500">Drop servers here</p>}
          </Droppable>
        )}
      </div>
    );
  }

  // Brand-new account: no resource summary / quick console noise, just the calm "deploy your first server" card + wallet & tickets.
  const noServers = props.servers.length === 0 && props.shared.length === 0;
  const visibleWidgets = noServers ? widgets.filter((w) => w !== "resources" && w !== "console") : widgets;
  const emptyCard = (
    <EmptyState
      testId="empty-servers"
      icon={<Rocket className="h-8 w-8" />}
      title="Deploy your first server"
      action={<Link href="/dashboard/deploy" className="btn-primary" data-testid="deploy-first"><Rocket className="h-4 w-4" /> Deploy your first server</Link>}
    >
      Pick your RAM, pay from your wallet, and your server boots in Doha with a ready-to-share address.
    </EmptyState>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-black text-white">Overview</h1>
          <p className="text-sm text-zinc-400">Drag widgets and servers to organise your dashboard — the layout is saved automatically.</p>
        </div>
        <Link href="/dashboard/deploy" className="btn-primary">
          <Rocket className="h-4 w-4" /> Add / Deploy New Server
        </Link>
      </div>

      {props.notices.length > 0 && <NoticeList notices={props.notices} />}

      {noServers && emptyCard}

      <DndContext sensors={sensors} onDragEnd={onWidgetEnd}>
        <SortableContext items={visibleWidgets} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {visibleWidgets.map((w) => (
              <SortableItem key={w} id={w}>
                {(h) => <Widget id={w} handle={<DragHandle {...h} />} {...props} />}
              </SortableItem>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {!noServers && <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Your servers</h2>
          <button className="btn-ghost btn-sm" onClick={addGroup}>
            <FolderPlus className="h-4 w-4" /> New group
          </button>
        </div>
        {props.servers.length === 0 ? emptyCard : (
          <DndContext sensors={sensors} collisionDetection={boardCollision} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd}>
            <SortableContext items={groups.map((g) => `grp:${g.id}`)} strategy={verticalListSortingStrategy}>
              <div className="space-y-4">
                {groups.map((g) => (
                  <SortableItem key={g.id} id={`grp:${g.id}`}>
                    {(h) => renderColumn(g.id, g.name, g.color, g.collapsed, g, <DragHandle {...h} />)}
                  </SortableItem>
                ))}
              </div>
            </SortableContext>
            {renderColumn(UNGROUPED, "Ungrouped", "#71717a", false)}
            <DragOverlay>{activeServer && byId[activeServer] ? <ServerCard server={byId[activeServer]} domainSuffix={settings.domainSuffix} /> : null}</DragOverlay>
          </DndContext>
        )}

        {props.shared.length > 0 && (
          <div className="rounded-2xl border border-white/10 bg-zinc-950/40 p-3">
            <div className="mb-3 flex items-center gap-2 font-semibold text-white">
              <Users className="h-4 w-4 text-accent" /> Shared with me
            </div>
            <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {props.shared.map((s) => (
                <ServerCard key={s.id} server={s} domainSuffix={settings.domainSuffix} />
              ))}
            </div>
          </div>
        )}
      </section>}
    </div>
  );
}

function WidgetFrame({ title, icon, handle, action, children }: { title: string; icon: React.ReactNode; handle: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="card h-full min-w-0 p-4">
      <div className="mb-3 flex items-center gap-2">
        {handle}
        <span className="text-brand">{icon}</span>
        <h3 className="flex-1 font-semibold text-white">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

function Widget({ id, handle, ...p }: Props & { id: string; handle: React.ReactNode }) {
  const [topUp, setTopUp] = useState(false);
  const { settings } = p;
  switch (id) {
    case "wallet":
      return (
        <WidgetFrame title="Wallet balance & transactions" icon={<Wallet className="h-4 w-4" />} handle={handle} action={<Link href="/dashboard/wallet" className="text-xs text-brand hover:underline">Full ledger</Link>}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="text-3xl font-black text-white">{formatMoney(p.balance, settings.currency)}</div>
            <button className="btn-primary btn-sm" onClick={() => setTopUp(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Funds / Top Up
            </button>
          </div>
          <ul className="mt-4 divide-y divide-white/5 text-sm">
            {p.transactions.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-zinc-200">{t.note ?? t.type}</span>
                  <span className="text-xs text-zinc-500">{dateTime(t.createdAt)}</span>
                </span>
                <span className={cn("font-mono", t.amount >= 0 ? "text-emerald-400" : "text-red-400")}>
                  {t.amount >= 0 ? "+" : ""}
                  {formatMoney(t.amount, settings.currency)}
                </span>
              </li>
            ))}
          </ul>
          {p.transactions.length === 0 && (
            <div data-testid="empty-transactions" className="mt-4">
              <EmptyState icon={<Wallet className="h-6 w-6" />} title="No transactions yet">Top up your wallet to deploy or renew a server — every charge and credit will show up here.</EmptyState>
            </div>
          )}
          <TopUpModal open={topUp} onClose={() => setTopUp(false)} config={settings.topUp} />
        </WidgetFrame>
      );
    case "resources": {
      const all = p.servers;
      const ram = all.reduce((s, x) => s + x.ramGb, 0);
      const running = all.filter((s) => s.status === "RUNNING").length;
      const nextExpiry = all.filter((s) => s.expiresAt).sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!))[0];
      return (
        <WidgetFrame title="Resource summary" icon={<Gauge className="h-4 w-4" />} handle={handle}>
          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              { label: "Servers", value: all.length },
              { label: "Running", value: running },
              { label: "RAM", value: `${ram} GB` },
              { label: "vCPU", value: all.reduce((s, x) => s + x.cpuCores, 0) },
              { label: "Storage", value: `${all.reduce((s, x) => s + x.storageGb, 0)} GB` },
              { label: "Shared", value: p.shared.length },
            ].map((m) => (
              <div key={m.label} className="rounded-xl bg-white/5 p-3">
                <div className="text-xl font-bold text-white">{m.value}</div>
                <div className="text-xs text-zinc-400">{m.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <div className="mb-1 flex justify-between text-xs text-zinc-400">
              <span>Running</span>
              <span>{running}/{all.length}</span>
            </div>
            <ProgressBar value={running} max={all.length || 1} />
          </div>
          {nextExpiry && <p className="mt-3 text-xs text-zinc-400">Next renewal: <span className="text-zinc-200">{nextExpiry.name}</span> on {dateTime(nextExpiry.expiresAt)}</p>}
        </WidgetFrame>
      );
    }
    case "console":
      return <QuickConsole handle={handle} servers={[...p.servers, ...p.shared].filter((s) => !s.isExternal && s.status !== "SUSPENDED" && s.status !== "INSTALLING")} />;
    case "tickets":
      return (
        <WidgetFrame title="Recent tickets" icon={<Ticket className="h-4 w-4" />} handle={handle} action={<Link href="/dashboard/support" className="text-xs text-brand hover:underline">Support desk</Link>}>
          <ul className="divide-y divide-white/5 text-sm">
            {p.tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/dashboard/support?ticket=${t.id}`} className="flex items-center justify-between gap-3 py-2 hover:text-brand">
                  <span className="min-w-0">
                    <span className="block truncate text-zinc-200">#{t.id} · {t.subject}</span>
                    <span className="text-xs text-zinc-500">{t.category} · <TimeAgo date={t.updatedAt} /></span>
                  </span>
                  <StatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
          {p.tickets.length === 0 && (
            <div data-testid="empty-tickets" className="mt-2">
              <EmptyState icon={<Ticket className="h-6 w-6" />} title="No tickets yet" action={<Link href="/dashboard/support" className="btn-ghost btn-sm">Open the support desk</Link>}>Questions about billing or your server? Our team replies here.</EmptyState>
            </div>
          )}
        </WidgetFrame>
      );
    default:
      return null;
  }
}

function QuickConsole({ servers, handle }: { servers: DashServer[]; handle: React.ReactNode }) {
  const [serverId, setServerId] = useState<string | null>(servers[0]?.id ?? null);
  const { lines, error, send } = useConsole(serverId, 2000, 60);
  const [cmd, setCmd] = useState("");
  const toast = useToast();
  return (
    <WidgetFrame
      title="Quick console"
      icon={<Terminal className="h-4 w-4" />}
      handle={handle}
      action={
        servers.length > 0 && (
          <select className="input !w-auto !py-1 text-xs" value={serverId ?? ""} onChange={(e) => setServerId(e.target.value)} aria-label="Server">
            {servers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )
      }
    >
      {servers.length === 0 ? (
        <p className="text-sm text-zinc-500">Deploy a server to use the console.</p>
      ) : (
        <>
          <div className="h-40 overflow-y-auto rounded-xl bg-black/60 p-3 font-mono text-[11px] leading-relaxed scrollbar-thin">
            {lines.slice(-40).map((l, i) => (
              <div key={`${l.ts}-${i}`} className={LEVEL_CLASS[l.level]}>{l.text}</div>
            ))}
            {error && <div className="text-red-400">{error}</div>}
            {!lines.length && !error && <div className="text-zinc-600">Waiting for output…</div>}
          </div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cmd.trim()) return;
              const r = await send(cmd);
              if (!r.ok) toast("error", r.error ?? "Failed");
              setCmd("");
            }}
          >
            <input className="input font-mono text-xs" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="say Hello!" aria-label="Command" />
            <button className="btn-primary btn-sm" aria-label="Send"><Send className="h-3.5 w-3.5" /></button>
          </form>
        </>
      )}
    </WidgetFrame>
  );
}

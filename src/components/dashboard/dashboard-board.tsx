"use client";

import { GettingStarted } from "./getting-started";
import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DndContext, DragOverlay, closestCorners, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { ChevronDown, FolderPlus, Pencil, Plus, Rocket, Trash2, Wallet, Ticket, Terminal, Gauge, Send, Users } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle, MoveButtons, Droppable, findContainer, moveBetween, type Columns } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/primitives";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status";
import { TopUpModal, type TopUpConfig } from "@/components/wallet/topup-modal";
import { useConsole, LEVEL_CLASS } from "@/components/server/hooks";
import { createGroup, deleteGroup, saveDashboardLayout, saveServerBoard, updateGroup } from "@/actions/dashboard";
import { formatMoney } from "@/lib/money";
import { cn, dateTime } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { moveByOffset } from "@/lib/dnd-helpers";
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
  const { t, lang: uiLang } = useT();
  const sensors = useDndSensors();
  const [topUp, setTopUp] = useState(false);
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

  /** Up/down buttons for touch screens: same result (and same saved order) as dragging the card. */
  function moveServer(container: string, id: string, delta: -1 | 1) {
    const next = { ...cols, [container]: moveByOffset(cols[container] ?? [], id, delta) };
    setCols(next);
    persist(next);
  }

  async function addGroup() {
    const name = await prompt({ title: t("dash.board.newGroup"), label: t("dash.board.groupName"), defaultValue: t("dash.board.newGroup"), confirmLabel: t("dash.board.createGroup") });
    if (!name) return;
    const res = await run(() => createGroup(name), { refresh: false });
    if (res.ok && res.data) {
      setGroups((g) => [...g, { id: res.data!.id, name, color: "#a1a1aa", collapsed: false }]);
      setCols((c) => ({ ...c, [res.data!.id]: [] }));
    }
  }

  function toggleCollapse(g: DashGroup) {
    setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, collapsed: !x.collapsed } : x)));
    void updateGroup(g.id, { collapsed: !g.collapsed });
  }

  async function rename(g: DashGroup) {
    const name = await prompt({ title: t("dash.board.renameGroup"), label: t("dash.board.groupName"), defaultValue: g.name, confirmLabel: t("dash.board.rename") });
    if (!name) return;
    setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, name } : x)));
    await run(() => updateGroup(g.id, { name }), { refresh: false, success: t("dash.board.renamed") });
  }

  async function remove(g: DashGroup) {
    if (!(await confirm({ title: t("dash.board.deleteTitle", { name: g.name }), body: t("dash.board.deleteBody"), confirmLabel: t("dash.board.deleteGroup") }))) return;
    await run(() => deleteGroup(g.id), { refresh: false, success: t("dash.board.deleted") });
    setGroups((gs) => gs.filter((x) => x.id !== g.id));
    setCols((c) => {
      const { [g.id]: moved, ...rest } = c;
      return { ...rest, [UNGROUPED]: [...rest[UNGROUPED], ...(moved ?? [])] };
    });
  }

  function renderColumn(id: string, title: string, color: string, collapsed: boolean, group?: DashGroup, handle?: React.ReactNode) {
    const ids = cols[id] ?? [];
    return (
      <div className={cn(group && "border-t border-border-subtle pt-1")}>
        {(group || groups.length > 0) && (
        <div className="flex items-center gap-2 py-2">
          {handle}
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
          <button onClick={() => group && toggleCollapse(group)} className="flex min-h-9 coarse:min-h-11 flex-1 items-center gap-2 text-start text-sm font-medium tracking-tight text-text-primary">
            {title}
            <span className="num text-xs font-normal text-text-muted">{ids.length}</span>
            {group && <ChevronDown className={cn("h-4 w-4 text-text-muted", collapsed && "-rotate-90 rtl:rotate-90")} />}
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
                title={t("dash.board.groupColor")} aria-label={t("dash.board.groupColor")}
              />
              <button onClick={() => rename(group)} className="inline-flex coarse:min-h-11 coarse:min-w-11 items-center justify-center rounded p-1 text-text-muted hover:text-text-primary" aria-label={t("dash.board.renameGroup")}><Pencil className="h-3.5 w-3.5" /></button>
              <button onClick={() => remove(group)} className="inline-flex coarse:min-h-11 coarse:min-w-11 items-center justify-center rounded p-1 text-text-muted hover:text-status-offline" aria-label={t("dash.board.deleteGroup")}><Trash2 className="h-3.5 w-3.5" /></button>
            </>
          )}
        </div>
        )}
        {!collapsed && (
          <Droppable id={`col:${id}`} className="min-h-20 py-3">
            <SortableContext items={ids.map((x) => `srv:${x}`)} strategy={verticalListSortingStrategy}>
              <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {ids.map((sid) =>
                  byId[sid] ? (
                    <SortableItem key={sid} id={`srv:${sid}`} className="min-w-0">
                      {(h) => (
                        <ServerCard
                          server={byId[sid]}
                          domainSuffix={settings.domainSuffix}
                          handle={
                            <span className="flex flex-col items-center gap-1">
                              <DragHandle {...h} className="mt-0.5" />
                              <MoveButtons label={byId[sid].name} canBack={ids.indexOf(sid) > 0} canForward={ids.indexOf(sid) < ids.length - 1} onBack={() => moveServer(id, sid, -1)} onForward={() => moveServer(id, sid, 1)} />
                            </span>
                          }
                        />
                      )}
                    </SortableItem>
                  ) : null,
                )}
              </div>
            </SortableContext>
            {ids.length === 0 && <p className="py-4 text-center text-xs text-text-muted">{t("dash.board.drop")}</p>}
          </Droppable>
        )}
      </div>
    );
  }

  // Brand-new account: no resource summary / quick console noise, just the calm "deploy your first server" card + wallet & tickets.
  const noServers = props.servers.length === 0 && props.shared.length === 0;
  const ticketsComplete = props.tickets.length < 5;
  const visibleWidgets = noServers ? widgets.filter((w) => w !== "resources" && w !== "console") : widgets;
  const emptyCard = (
    <EmptyState
      testId="empty-servers"
      icon={<Rocket className="h-8 w-8" />}
      title={t("dash.board.noServers")}
    >
      {t("dash.board.noServersBody")}
    </EmptyState>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-2xl">{t("nav.overview")}</h1>
          <p className="text-sm text-text-secondary">{t("dash.board.sub")}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex min-h-11 flex-1 items-center gap-2 whitespace-nowrap rounded-lg border border-border-subtle bg-bg-inset ps-3 pe-1 sm:min-h-10 sm:flex-none" data-testid="wallet-pill">
            <Wallet className="h-4 w-4 shrink-0 text-text-muted" />
            <Link href="/dashboard/wallet" className="num coarse:inline-flex coarse:min-h-11 coarse:items-center text-sm font-medium text-text-primary hover:underline" aria-label={t("dash.walletBalance")}><bdi dir="ltr">{formatMoney(props.balance, settings.currency)}</bdi></Link>
            <button className="btn-ghost ms-auto min-h-11 shrink-0 whitespace-nowrap px-3 py-1 text-xs sm:min-h-9" onClick={() => setTopUp(true)} aria-label={t("dash.addFunds")}>
              <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{t("dash.addFunds")}</span>
            </button>
          </div>
          <Link href="/configure" className="btn-primary min-h-11 flex-1 sm:min-h-10 sm:flex-none" data-testid="deploy-server">
            <Rocket className="h-4 w-4" /> {t("dash.deployServer")}
          </Link>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-3" data-testid="dashboard-summary">
        {[
          { label: t("dash.board.servers"), value: String(props.servers.length), href: noServers ? null : "#your-servers" },
          // Only the 5 most recent tickets are loaded: the count is exact only while that list is not full.
          { label: ticketsComplete ? t("dash.board.openTickets") : t("dash.board.recentOpenTickets"), value: String(props.tickets.filter((t) => t.status === "OPEN" || t.status === "PENDING").length), href: "/dashboard/support" },
        ].map((m) => {
          const tile = "coarse:min-h-11 flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-bg-surface px-4 py-3";
          const body = (
            <>
              <span className="eyebrow">{m.label}</span>
              <span className="num truncate font-mono text-xl font-semibold text-text-primary">{m.value}</span>
            </>
          );
          return m.href ? (
            <Link key={m.label} href={m.href} className={cn(tile, "transition-colors hover:border-border-strong")}>{body}</Link>
          ) : (
            <div key={m.label} className={tile}>{body}</div>
          );
        })}
      </div>
      <TopUpModal open={topUp} onClose={() => setTopUp(false)} config={settings.topUp} lang={uiLang} />

      <GettingStarted hasServers={!noServers} />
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

      {!noServers && <section id="your-servers" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="display text-lg">{t("dash.board.yourServers")}</h2>
          <button className="btn-ghost btn-sm" onClick={addGroup}>
            <FolderPlus className="h-4 w-4" /> {t("dash.board.newGroup")}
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
            {renderColumn(UNGROUPED, t("dash.board.ungrouped"), "#71717a", false)}
            <DragOverlay>{activeServer && byId[activeServer] ? <ServerCard server={byId[activeServer]} domainSuffix={settings.domainSuffix} quick={false} /> : null}</DragOverlay>
          </DndContext>
        )}

        {props.shared.length > 0 && (
          <div className="border-t border-border-subtle pt-3">
            <div className="mb-3 flex items-center gap-2 font-medium tracking-tight text-text-primary">
              <Users className="h-4 w-4 text-text-muted" /> {t("dash.board.shared")}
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
    <div className="h-full min-w-0 border-t border-border-subtle pt-4">
      <div className="mb-3 flex items-center gap-2">
        {handle}
        <span className="text-text-muted">{icon}</span>
        <h2 className="flex-1 text-sm font-medium tracking-tight text-text-primary">{title}</h2>
        {action}
      </div>
      {children}
    </div>
  );
}

function Widget({ id, handle, ...p }: Props & { id: string; handle: React.ReactNode }) {
  const { settings } = p;
  const { t, lang } = useT();
  switch (id) {
    case "wallet":
      return (
        <WidgetFrame title={t("dash.board.recentTx")} icon={<Wallet className="h-4 w-4" />} handle={handle} action={<Link href="/dashboard/wallet" className="coarse:inline-flex coarse:min-h-11 coarse:items-center text-xs text-text-secondary hover:text-text-primary hover:underline">{t("dash.board.fullLedger")}</Link>}>
          <ul className="divide-y divide-border-subtle text-sm">
            {p.transactions.slice(0, 5).map((tx) => (
              <li key={tx.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-text-primary">{tx.note ?? tx.type}</span>
                  <span className="num text-xs text-text-secondary">{dateTime(tx.createdAt, lang)}</span>
                </span>
                <span dir="ltr" className={cn("num shrink-0", tx.amount >= 0 ? "text-text-primary" : "text-text-secondary")}>
                  {tx.amount >= 0 ? "+" : ""}
                  {formatMoney(tx.amount, settings.currency)}
                </span>
              </li>
            ))}
          </ul>
          {p.transactions.length === 0 && (
            <div data-testid="empty-transactions">
              <EmptyState icon={<Wallet className="h-6 w-6" />} title={t("dash.board.noTx")}>{t("dash.board.noTxBody")}</EmptyState>
            </div>
          )}
        </WidgetFrame>
      );
    case "resources": {
      const all = p.servers;
      const ram = all.reduce((s, x) => s + x.ramGb, 0);
      const running = all.filter((s) => s.status === "RUNNING").length;
      const nextExpiry = all.filter((s) => s.expiresAt).sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!))[0];
      return (
        <WidgetFrame title={t("dash.board.resources")} icon={<Gauge className="h-4 w-4" />} handle={handle}>
          <dl className="num grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border-subtle bg-bg-elevated text-sm sm:grid-cols-6" data-testid="resource-strip">
            {[
              { label: t("dash.board.servers"), value: all.length },
              { label: t("dash.board.running"), value: `${running}/${all.length}` },
              { label: "RAM", value: `${ram} GB` },
              { label: "vCPU", value: all.reduce((s, x) => s + x.cpuCores, 0) },
              { label: t("dash.board.storage"), value: `${all.reduce((s, x) => s + x.storageGb, 0)} GB` },
              { label: t("dash.board.sharedShort"), value: p.shared.length },
            ].map((m) => (
              <div key={m.label} className="flex min-w-0 flex-col bg-bg-surface px-3 py-2">
                <dd className="font-mono font-medium text-text-primary" dir="ltr">{m.value}</dd>
                <dt className="eyebrow font-sans">{m.label}</dt>
              </div>
            ))}
          </dl>
          {nextExpiry && <p className="mt-3 text-xs text-text-secondary">{t("dash.board.nextRenewal")} <span className="text-text-primary">{nextExpiry.name}</span> {t("dash.board.on")} <span className="num">{dateTime(nextExpiry.expiresAt, lang)}</span></p>}
        </WidgetFrame>
      );
    }
    case "console":
      return <QuickConsole handle={handle} servers={[...p.servers, ...p.shared].filter((s) => !s.isExternal && s.status !== "SUSPENDED" && s.status !== "INSTALLING")} />;
    case "tickets":
      return (
        <WidgetFrame title={t("dash.board.recentTickets")} icon={<Ticket className="h-4 w-4" />} handle={handle} action={<Link href="/dashboard/support" className="coarse:inline-flex coarse:min-h-11 coarse:items-center text-xs text-text-secondary hover:text-text-primary hover:underline">{t("dash.board.supportDesk")}</Link>}>
          <ul className="divide-y divide-border-subtle text-sm">
            {p.tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/dashboard/support?ticket=${t.id}`} className="flex items-center justify-between gap-3 py-2 hover:text-text-primary">
                  <span className="min-w-0">
                    <span className="num block truncate text-text-primary">#{t.id} · {t.subject}</span>
                    <span className="text-xs text-text-muted">{t.category} · <TimeAgo date={t.updatedAt} /></span>
                  </span>
                  <StatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
          {p.tickets.length === 0 && (
            <div data-testid="empty-tickets" className="mt-2">
              <EmptyState icon={<Ticket className="h-6 w-6" />} title={t("dash.board.noTickets")} action={<Link href="/dashboard/support" className="btn-ghost btn-sm">{t("dash.board.openDesk")}</Link>}>{t("dash.board.noTicketsBody")}</EmptyState>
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
  const { t } = useT();
  return (
    <WidgetFrame
      title={t("dash.board.quickConsole")}
      icon={<Terminal className="h-4 w-4" />}
      handle={handle}
      action={
        servers.length > 0 && (
          <select className="input !w-auto min-w-0 max-w-[45%] !py-1 text-xs" value={serverId ?? ""} onChange={(e) => setServerId(e.target.value)} aria-label={t("dash.board.server")}>
            {servers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )
      }
    >
      {servers.length === 0 ? (
        <p className="text-sm text-text-muted">{t("dash.board.deployToUse")}</p>
      ) : (
        <>
          <div className="h-40 overflow-y-auto rounded-lg border border-border-subtle bg-bg-inset p-3 font-mono text-[11px] leading-relaxed scrollbar-thin">
            {lines.slice(-40).map((l, i) => (
              <div key={`${l.ts}-${i}`} className={LEVEL_CLASS[l.level]}>{l.text}</div>
            ))}
            {error && <div className="text-status-offline">{error}</div>}
            {!lines.length && !error && <div className="text-text-muted">{t("dash.board.waiting")}</div>}
          </div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cmd.trim()) return;
              const r = await send(cmd);
              if (!r.ok) toast("error", r.error ?? t("err.failed"));
              setCmd("");
            }}
          >
            <input className="input font-mono text-xs" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="say Hello!" aria-label={t("dash.board.command")} dir="ltr" />
            <button className="btn-primary btn-sm" aria-label={t("dash.board.send")}><Send className="h-3.5 w-3.5 rtl:-scale-x-100" /></button>
          </form>
        </>
      )}
    </WidgetFrame>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent } from "@dnd-kit/core";
import { AlertTriangle, AlertOctagon, Ban, Server as ServerIcon, Globe2, MessageSquare, CheckCircle, ExternalLink, EyeOff, FileUp, LayoutGrid, MemoryStick, Pencil, Play, Plus, RotateCw, Search, Square, Table2, Trash2, Wrench, Network, CopyPlus, Archive, Download, Radio } from "lucide-react";
import { useDndSensors, Draggable, Droppable } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { Modal, Tabs, Toggle, ProgressBar, Field } from "@/components/ui/primitives";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { bulkServerAction } from "@/actions/admin/bulk";
import { StatusBadge } from "@/components/ui/status";
import { broadcastNode } from "@/actions/admin/ops";
import { Megaphone } from "lucide-react";
import { saveServerAsTemplate } from "@/actions/advanced";
import { adminDeleteServerRecordAction, adminEditServer, adminPower, adminReinstall, adminSuspend, adminTerminate, adminUnsuspend, bulkImportServers, importServer, migrateServer, reassignServer, resyncDns, setShowOnStatus, setStaffOnly } from "@/actions/admin/servers";
import { Countdown } from "@/components/panel/grace-banner";
import { ArchivedServers, type ArchivedRow } from "@/components/admin/archived-servers";
import { archiveServerAction } from "@/actions/admin/archive";
import { formatMoney } from "@/lib/money";
import { JAVA_VERSIONS, SOFTWARE_INFO } from "@/lib/minecraft";
import { cn, shortDate } from "@/lib/utils";
import { outsidePoolWarning, type PortPoolView } from "@/lib/ports";

type Row = {
  id: string; name: string; status: string; software: string; version: string; ramGb: number; cpuCores: number; storageGb: number; backupSlots: number;
  numericIp: string | null; port: number | null; subdomain: string | null; ownerId: string; ownerLabel: string; nodeId: string | null; nodeLabel: string | null;
  provisioner: string; isExternal: boolean; countsTowardPool: boolean; monthlyPrice: number; expiresAt: string | null; suspendedReason: string | null;
  billingState: "ACTIVE" | "GRACE_PERIOD" | "DELETED"; graceEndsAt: string | null; staffOnly: boolean; showOnStatus: boolean;
  lastPlayers: number | null; lastMaxPlayers: number | null; ghost: boolean; hasFolder?: boolean;
  bedrockPort: number | null; dnsStatus: string | null; dnsError: string | null; vcpu: import("@/lib/vcpu-status").VcpuStatus;
};
type U = { id: string; name: string | null; email: string };
type N = { id: string; name: string; flag: string; region: string; status: string; maxSlots: number; maxRamGb: number; provisioner: string };
type View = "table" | "users" | "nodes" | "archived";

/** Online / Offline with the last reported player count (refreshed every 20 s by the board). */
function LiveStatus({ status, players, max }: { status: string; players: number | null; max: number | null }) {
  const online = status === "RUNNING";
  return (
    <div className="flex items-center gap-2 text-xs" data-testid="live-status">
      <span className={cn("inline-flex items-center gap-1.5 font-semibold", online ? "text-status-online" : "text-text-secondary")}>
        <span className={cn("h-2 w-2 rounded-full", online ? "bg-status-online" : "bg-text-muted")} aria-hidden /> {online ? "Online" : "Offline"}
      </span>
      <span className="text-text-secondary tabular-nums" data-testid="live-players">{online ? `${players ?? 0}${max ? `/${max}` : ""} players` : "-"}</span>
    </div>
  );
}

function MiniCard({ s, domainSuffix }: { s: Row; domainSuffix: string }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold text-text-primary">{s.name}</span>
        <StatusBadge status={s.status} />
      </div>
      <div className="mt-1 truncate font-mono text-[11px] text-text-secondary">{s.subdomain ? `${s.subdomain}.${domainSuffix}` : `${s.numericIp ?? "-"}:${s.port ?? ""}`}</div>
      <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-text-secondary">
        <span className="inline-flex items-center gap-1"><MemoryStick className="h-3 w-3" />{s.ramGb} GB</span>
        <span>{SOFTWARE_INFO[s.software as keyof typeof SOFTWARE_INFO]?.label} {s.version}</span>
        {s.isExternal && <span className="badge bg-bg-elevated">{s.countsTowardPool ? "External · in pool" : "External"}</span>}
        {s.staffOnly && <span className="badge bg-bg-elevated text-text-secondary">Staff only</span>}
      </div>
      {s.billingState === "GRACE_PERIOD" && s.graceEndsAt && (
        <div className="mt-2 rounded-lg bg-status-offline/15 px-2 py-1 text-[11px] text-status-offline">Unpaid · deletes in <Countdown to={s.graceEndsAt} className="font-mono font-semibold" /></div>
      )}
    </div>
  );
}

export function ServerBoard({ archived = [], isAdmin, perms, currency, domainSuffix, servers, users, nodes, portPool }: { archived?: ArchivedRow[]; isAdmin: boolean; perms: { power: boolean; template: boolean; broadcast: boolean; viewAll: boolean; console: boolean }; currency: string; domainSuffix: string; servers: Row[]; users: U[]; nodes: N[]; portPool: PortPoolView }) {
  const sensors = useDndSensors();
  const router = useRouter();
  // Keep status / player counts live without a manual reload.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 20_000);
    return () => clearInterval(t);
  }, [router]);
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sayOpen, setSayOpen] = useState<string | null>(null);
  const [suspendFor, setSuspendFor] = useState<{ id: string; name: string; reason: string } | null>(null);
  const [view, setView] = useState<View>("table");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [dragging, setDragging] = useState<Row | null>(null);
  const [confirmMove, setConfirmMove] = useState<{ kind: "user" | "node"; server: Row; targetId: string; label: string } | null>(null);
  const [extraUserCols, setExtraUserCols] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [edit, setEdit] = useState<Row | null>(null);
  const [cast, setCast] = useState<{ id: string; text: string; maintenance: boolean } | null>(null);

  const filtered = useMemo(
    () =>
      servers.filter(
        (s) =>
          (statusFilter === "ALL" || s.status === statusFilter) &&
          (!q || `${s.name} ${s.ownerLabel} ${s.numericIp} ${s.subdomain ?? ""}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [servers, q, statusFilter],
  );

  const visibleIds = filtered.map((s) => s.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const selectedIds = servers.filter((s) => selected.has(s.id)).map((s) => s.id);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function bulk(action: "restart" | "dns" | "say", message?: string) {
    const r = await run(() => bulkServerAction(selectedIds, action, message));
    if (r.ok) setSelected(new Set());
    return r.ok;
  }

  const userCols = useMemo(() => {
    const ids = new Set([...servers.map((s) => s.ownerId), ...extraUserCols]);
    return users.filter((u) => ids.has(u.id));
  }, [servers, users, extraUserCols]);

  function onEnd(e: DragEndEvent) {
    setDragging(null);
    if (!e.over || !isAdmin) return;
    const s = servers.find((x) => x.id === String(e.active.id));
    const over = String(e.over.id);
    if (!s) return;
    if (over.startsWith("user:")) {
      const uid = over.slice(5);
      if (uid === s.ownerId) return;
      const u = users.find((x) => x.id === uid);
      setConfirmMove({ kind: "user", server: s, targetId: uid, label: u?.name ?? u?.email ?? "user" });
    } else if (over.startsWith("node:")) {
      const nid = over.slice(5);
      if (nid === s.nodeId) return;
      const n = nodes.find((x) => x.id === nid);
      setConfirmMove({ kind: "node", server: s, targetId: nid, label: n ? `${n.flag} ${n.name}` : "node" });
    }
  }

  const statuses = ["ALL", "RUNNING", "STOPPED", "STARTING", "INSTALLING", "CRASHED", "SUSPENDED"];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-2xl">Servers & nodes</h1>
          <p className="text-sm text-text-secondary">{servers.length} servers{filtered.length !== servers.length && ` · ${filtered.length} shown`} · drag a card onto another user to reassign it, or onto another node to migrate it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {perms.broadcast && <button className="btn-ghost" data-testid="broadcast-node" onClick={() => setCast({ id: nodes[0]?.id ?? "", text: "Node rebooting in 5 minutes for maintenance, please find a safe spot and log off. Back shortly!", maintenance: false })}><Megaphone className="h-4 w-4" /> Broadcast to node</button>}
          {isAdmin && <button className="btn-primary" onClick={() => setImportOpen(true)}><Plus className="h-4 w-4" /> Add existing server</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          tabs={[
            { id: "table", label: <span className="inline-flex items-center gap-1.5"><Table2 className="h-4 w-4" />Table</span> },
            { id: "users", label: <span className="inline-flex items-center gap-1.5"><LayoutGrid className="h-4 w-4" />User ownership</span> },
            { id: "nodes", label: <span className="inline-flex items-center gap-1.5"><Network className="h-4 w-4" />Node location</span> },
            ...(isAdmin ? [{ id: "archived", label: <span className="inline-flex items-center gap-1.5" data-testid="tab-archived"><Archive className="h-4 w-4" />Archived ({archived.length})</span> }] : []),
          ]}
          value={view}
          onChange={(v) => setView(v as View)}
        />
        <div className="relative min-w-40 flex-1 basis-full sm:basis-auto sm:min-w-56">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-text-secondary" />
          <input className="input pl-9" placeholder="Search servers, owners, IPs…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        </div>
        <select className="input !w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status filter">
          {statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {view === "archived" && isAdmin && <ArchivedServers rows={archived} />}

      {servers.length === 0 && view !== "archived" && (
        <div className="card card-pad flex flex-col items-center gap-2 py-12 text-center" data-testid="servers-empty">
          <ServerIcon className="h-8 w-8 text-text-muted" />
          <p className="text-base font-semibold text-text-primary">No customer servers deployed yet, ready for your first player order</p>
          <p className="max-w-md text-sm text-text-secondary">Orders from the storefront appear here the moment they are paid. Staff can also import an existing server.</p>
        </div>
      )}

      {view === "table" && selectedIds.length > 0 && (
        <div className="card card-pad flex flex-wrap items-center gap-2 border-border-strong" data-testid="bulk-toolbar" role="toolbar" aria-label="Bulk server actions">
          <span className="text-sm font-semibold text-text-primary tabular-nums">{selectedIds.length} selected</span>
          {perms.power && (
            <button
              className="btn-ghost btn-sm"
              data-testid="bulk-restart"
              disabled={pending}
              onClick={async () => {
                if (await confirm({ title: `Restart ${selectedIds.length} server(s)?`, body: "Players on these servers are disconnected while they restart. Servers are restarted one after another.", confirmLabel: "Restart selected", danger: false })) await bulk("restart");
              }}
            >
              <RotateCw className="h-3.5 w-3.5" /> Restart selected
            </button>
          )}
          {perms.viewAll && <button className="btn-ghost btn-sm" data-testid="bulk-dns" disabled={pending} onClick={() => void bulk("dns")}><Globe2 className="h-3.5 w-3.5" /> Re-sync Cloudflare DNS</button>}
          {perms.console && <button className="btn-ghost btn-sm" data-testid="bulk-say" disabled={pending} onClick={() => setSayOpen("")}><MessageSquare className="h-3.5 w-3.5" /> Broadcast /say</button>}
          <button className="btn-ghost btn-sm ms-auto" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {view === "table" && servers.length > 0 && (
        <div className="card table-scroll table-scroll-sticky table-scroll-cue">
          <table className="data-table min-w-[48rem]">
            <thead><tr><th className="w-8"><label className="inline-flex items-center justify-center coarse:min-h-11 coarse:min-w-11"><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(visibleIds))} aria-label="Select all servers" data-testid="bulk-select-all" /></label></th><th>Server</th><th>Owner</th><th>Node</th><th>Address</th><th>Resources</th><th>Billing</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id}>
                  <td><label className="inline-flex items-center justify-center coarse:min-h-11 coarse:min-w-11"><input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Select ${s.name}`} data-testid={`bulk-select-${s.id}`} /></label></td>
                  <td><div className="font-medium text-text-primary">{s.name}</div><div className="text-xs text-text-secondary">{SOFTWARE_INFO[s.software as keyof typeof SOFTWARE_INFO]?.label} {s.version} · {s.provisioner}{s.isExternal ? " · imported" : ""}</div></td>
                  <td className="text-text-secondary">{s.ownerLabel}</td>
                  <td className="text-text-secondary">{s.nodeLabel ?? <span className="text-text-secondary">external</span>}</td>
                  <td className="font-mono text-xs">
                    {s.numericIp}:{s.port}
                    {s.bedrockPort && <div className="text-text-secondary">bedrock udp {s.bedrockPort}</div>}
                    {s.subdomain && (
                      <div className="flex items-center gap-1">
                        <span className="text-text-primary">{s.subdomain}.{domainSuffix}</span>
                        <span
                          title={s.dnsError ?? (s.dnsStatus === "ACTIVE" ? "A + SRV live" : s.dnsStatus === "PENDING" ? "DNS sync in progress" : "DNS not automated")}
                          className={cn("badge whitespace-nowrap !px-1.5", s.dnsStatus === "ACTIVE" ? "bg-status-online/15 text-status-online" : s.dnsStatus === "ERROR" ? "bg-status-offline/15 text-status-offline" : "bg-status-pending/15 text-status-pending")}
                        >
                          {s.dnsStatus === "ACTIVE" ? "DNS" : s.dnsStatus === "ERROR" ? "DNS!" : s.dnsStatus === "PENDING" ? "DNS…" : "no DNS"}
                        </span>
                        <button className="touch-target relative rounded p-0.5 text-text-secondary hover:text-text-primary" title="Re-sync DNS" aria-label={`Re-sync DNS for ${s.name}`} onClick={() => run(() => resyncDns(s.id))}>
                          <RotateCw className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="font-mono text-xs">{s.ramGb} GB · {s.cpuCores} vCPU · {s.storageGb} GB
                    {s.vcpu.state === "enforced" && <div><span className="badge bg-status-online/15 text-status-online !px-1.5" data-testid="vcpu-enforced">vCPU Enforced ({s.vcpu.vcpu} vCPU)</span></div>}
                    {s.vcpu.state === "not-enforced" && <div><span className="badge bg-status-pending/15 text-status-pending !px-1.5" data-testid="vcpu-not-enforced">vCPU not enforced</span></div>}
                    {!s.countsTowardPool && <div className="text-text-secondary">excluded from pool</div>}</td>
                  <td className="text-xs">
                    {s.monthlyPrice ? formatMoney(s.monthlyPrice, currency) : "-"}
                    {s.billingState === "GRACE_PERIOD" && s.graceEndsAt ? (
                      <div className="mt-1 inline-flex items-center gap-1 rounded bg-status-offline/15 px-1.5 py-0.5 text-status-offline" title="Unpaid, server is paused and will be deleted when the countdown ends">
                        <AlertOctagon className="h-3 w-3" /> <Countdown to={s.graceEndsAt} className="font-mono font-semibold" /> left
                      </div>
                    ) : (
                      <div className="text-text-secondary">{shortDate(s.expiresAt)}</div>
                    )}
                    {s.staffOnly && <div className="mt-1"><span className="badge bg-bg-elevated text-text-secondary">Staff only</span></div>}
                  </td>
                  <td><LiveStatus status={s.status} players={s.lastPlayers} max={s.lastMaxPlayers} /><div className="mt-1"><StatusBadge status={s.status} /></div>{s.suspendedReason && <div className="mt-1 max-w-40 truncate text-[11px] text-status-pending" title={s.suspendedReason}>{s.suspendedReason}</div>}</td>
                  <td className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1">
                      <Link href={`/dashboard/servers/${s.id}`} className="btn-primary btn-sm" data-testid={`manage-server-${s.id}`} title="Open this server's control panel"><ExternalLink className="h-3.5 w-3.5" /> Manage Server</Link>
                      {perms.power && s.provisioner !== "EXTERNAL" && s.status !== "SUSPENDED" && (
                        <>
                          <button className="btn-ghost btn-sm" title="Start" aria-label={`Start ${s.name}`} disabled={pending} onClick={() => run(() => adminPower(s.id, "start"))}><Play className="h-3.5 w-3.5" /></button>
                          <button className="btn-ghost btn-sm" title="Restart" aria-label={`Restart ${s.name}`} disabled={pending} onClick={() => run(() => adminPower(s.id, "restart"))}><RotateCw className="h-3.5 w-3.5" /></button>
                          <button className="btn-ghost btn-sm" title="Stop" aria-label={`Stop ${s.name}`} disabled={pending} onClick={() => run(() => adminPower(s.id, "stop"))}><Square className="h-3.5 w-3.5" /></button>
                        </>
                      )}
                      {isAdmin && <button
                        className={cn("btn-ghost btn-sm", s.staffOnly && "text-text-secondary")}
                        title={s.staffOnly ? "Staff only, click to count it as a customer hosting spot again" : "Mark staff only (hidden, never uses a customer spot)"}
                        aria-pressed={s.staffOnly}
                        aria-label={`${s.staffOnly ? "Count" : "Mark"} ${s.name} ${s.staffOnly ? "as a customer hosting spot" : "as staff only"}`}
                        onClick={() => run(() => setStaffOnly(s.id, !s.staffOnly))}
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                      </button>}
                      {isAdmin && s.status !== "TERMINATED" && s.status !== "ARCHIVED" && <button
                        className={cn("btn-ghost btn-sm", s.showOnStatus && "text-text-primary")}
                        title={s.showOnStatus ? "Listed on the public status page, click to hide it" : "List on the public status page (needs a subdomain)"}
                        aria-pressed={s.showOnStatus}
                        aria-label={`${s.showOnStatus ? "Hide" : "Show"} ${s.name} on the public status page`}
                        onClick={() => run(() => setShowOnStatus(s.id, !s.showOnStatus))}
                      >
                        <Radio className="h-3.5 w-3.5" />
                      </button>}
                      {perms.template && !s.isExternal && (
                        <button className="btn-ghost btn-sm" title="Save as store template" aria-label={`Save ${s.name} as template`} onClick={async () => { const n = await prompt({ title: "Save as store template", label: "Template name", defaultValue: `${s.name} template`, confirmLabel: "Save template" }); if (n) void run(() => saveServerAsTemplate(s.id, n), { refresh: false }); }}>
                          <CopyPlus className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isAdmin && (
                        <>
                          <button className="btn-ghost btn-sm" title="Edit" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}><Pencil className="h-3.5 w-3.5" /></button>
                          {s.status === "SUSPENDED" ? (
                            <button className="btn-ghost btn-sm text-text-primary" title="Unsuspend" aria-label={`Unsuspend ${s.name}`} onClick={() => run(() => adminUnsuspend(s.id))}><CheckCircle className="h-3.5 w-3.5" /></button>
                          ) : (
                            <button className="btn-ghost btn-sm text-status-pending" title="Suspend" aria-label={`Suspend ${s.name}`} onClick={() => setSuspendFor({ id: s.id, name: s.name, reason: "Terms of service violation" })}><Ban className="h-3.5 w-3.5" /></button>
                          )}
                          {!s.isExternal && <button className="btn-ghost btn-sm" title="Reinstall runtime" aria-label={`Reinstall ${s.name}`} onClick={async () => { if (await confirm({ title: `Reinstall ${s.name}?`, body: "Re-creates the container / panel server. Files on local nodes are kept.", confirmLabel: "Reinstall", danger: false })) void run(() => adminReinstall(s.id)); }}><Wrench className="h-3.5 w-3.5" /></button>}
                          {s.ghost && <button className="btn-ghost btn-sm text-status-offline" title="Delete record (external / unlinked server)" data-testid={`delete-record-${s.id}`} onClick={async () => { if (await confirm({ title: `Delete the record for ${s.name}?`, body: "Hard-deletes this external / unlinked server's record, its Cloudflare DNS records and its port. A linked Crafty server is deleted too (already-gone is fine). This cannot be undone.", confirmLabel: "Delete record", typed: s.name })) void run(() => adminDeleteServerRecordAction(s.id, s.name)); }}><Trash2 className="h-3.5 w-3.5" /> Delete record</button>}
                          {s.hasFolder && <a className="btn-ghost btn-sm" title="Download server ZIP" aria-label={`Download ${s.name} as ZIP`} href={`/api/admin/servers/${s.id}/download`} data-testid={`download-zip-${s.id}`}><Download className="h-3.5 w-3.5" /></a>}
                          {!s.ghost && s.provisioner !== "CRAFTY" && <button className="btn-ghost btn-sm text-status-pending" title="Archive & delete" aria-label={`Archive and delete ${s.name}`} data-testid={`archive-${s.id}`} onClick={async () => { if (await confirm({ title: `Archive ${s.name}?`, body: "Stops and removes the container, frees its port and Cloudflare records, and moves the data folder to the archive. The name stays reserved and you can restore it later.", confirmLabel: "Archive & delete", typed: s.name })) void run(() => archiveServerAction(s.id, s.name)); }}><Archive className="h-3.5 w-3.5" /></button>}
                          <button className="btn-ghost btn-sm text-status-offline" title="Terminate" aria-label={`Terminate ${s.name}`} onClick={async () => { if (await confirm({ title: `Terminate ${s.name}?`, body: "This deletes the runtime and local files and frees its capacity. It cannot be undone.", confirmLabel: "Terminate server", typed: s.name })) void run(() => adminTerminate(s.id)); }} data-testid={`terminate-${s.id}`}><Trash2 className="h-3.5 w-3.5" /></button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={9} className="py-8 text-center text-text-secondary">No servers match.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {view !== "table" && view !== "archived" && (
        <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setDragging(servers.find((s) => s.id === String(e.active.id)) ?? null)} onDragEnd={onEnd}>
          {view === "users" && (
            <div className="flex items-center gap-2">
              <input className="input max-w-xs" placeholder="Add a user column (search email)…" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} list="all-users" aria-label="Add user column" />
              <datalist id="all-users">{users.map((u) => <option key={u.id} value={u.email}>{u.name}</option>)}</datalist>
              <button
                className="btn-ghost btn-sm"
                onClick={() => {
                  const u = users.find((x) => x.email === userSearch.trim());
                  if (u) setExtraUserCols((c) => [...new Set([...c, u.id])]);
                  setUserSearch("");
                }}
              >
                Add column
              </button>
            </div>
          )}
          <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
            {view === "users" &&
              userCols.map((u) => {
                const items = filtered.filter((s) => s.ownerId === u.id);
                return (
                  <Droppable key={u.id} id={`user:${u.id}`} className="w-72 shrink-0 rounded-2xl border border-border-subtle bg-bg-canvas transition">
                    <div className="border-b border-border-subtle p-3">
                      <div className="truncate font-semibold text-text-primary">{u.name ?? u.email}</div>
                      <div className="truncate text-xs text-text-secondary">{u.email} · {items.length} server(s) · {items.reduce((a, s) => a + s.ramGb, 0)} GB</div>
                    </div>
                    <div className="min-h-24 space-y-2 p-3">
                      {items.map((s) => (isAdmin ? <Draggable key={s.id} id={s.id}><MiniCard s={s} domainSuffix={domainSuffix} /></Draggable> : <MiniCard key={s.id} s={s} domainSuffix={domainSuffix} />))}
                      {items.length === 0 && <p className="py-6 text-center text-xs text-text-muted">Drop a server to assign it</p>}
                    </div>
                  </Droppable>
                );
              })}
            {view === "nodes" && (
              <>
                {nodes.map((n) => {
                  const items = filtered.filter((s) => s.nodeId === n.id);
                  const pool = servers.filter((s) => s.nodeId === n.id && s.countsTowardPool);
                  const ram = pool.reduce((a, s) => a + s.ramGb, 0);
                  return (
                    <Droppable key={n.id} id={`node:${n.id}`} className="w-80 shrink-0 rounded-2xl border border-border-subtle bg-bg-canvas transition">
                      <div className="space-y-2 border-b border-border-subtle p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-text-primary">{n.flag} {n.name}</span>
                          <StatusBadge status={n.status} />
                        </div>
                        <div className="text-xs text-text-secondary">{n.region} · {n.provisioner}</div>
                        <div className="text-xs text-text-secondary">Slots {pool.length}/{n.maxSlots}</div>
                        <ProgressBar value={pool.length} max={n.maxSlots || 1} />
                        <div className="text-xs text-text-secondary">RAM {ram}/{n.maxRamGb} GB</div>
                        <ProgressBar value={ram} max={n.maxRamGb || 1} tone="accent" />
                      </div>
                      <div className="min-h-24 space-y-2 p-3">
                        {items.map((s) => (isAdmin ? <Draggable key={s.id} id={s.id}><MiniCard s={s} domainSuffix={domainSuffix} /></Draggable> : <MiniCard key={s.id} s={s} domainSuffix={domainSuffix} />))}
                        {items.length === 0 && <p className="py-6 text-center text-xs text-text-muted">Drop a server to migrate it here</p>}
                      </div>
                    </Droppable>
                  );
                })}
                <div className="w-72 shrink-0 rounded-2xl border border-dashed border-border-subtle p-3">
                  <div className="mb-2 font-semibold text-text-secondary">External / unassigned</div>
                  <div className="space-y-2">
                    {filtered.filter((s) => !s.nodeId).map((s) => (isAdmin ? <Draggable key={s.id} id={s.id}><MiniCard s={s} domainSuffix={domainSuffix} /></Draggable> : <MiniCard key={s.id} s={s} domainSuffix={domainSuffix} />))}
                  </div>
                </div>
              </>
            )}
          </div>
          <DragOverlay>{dragging && <div className="w-64 rotate-2"><MiniCard s={dragging} domainSuffix={domainSuffix} /></div>}</DragOverlay>
        </DndContext>
      )}

      <Modal open={!!confirmMove} onClose={() => setConfirmMove(null)} title={confirmMove?.kind === "user" ? "Reassign ownership?" : "Migrate to another node?"}>
        {confirmMove && (
          <>
            <p className="text-sm text-text-secondary">
              {confirmMove.kind === "user" ? (
                <>Transfer <strong>{confirmMove.server.name}</strong> from {confirmMove.server.ownerLabel} to <strong>{confirmMove.label}</strong>? The new owner gets full control and billing.</>
              ) : (
                <>Move <strong>{confirmMove.server.name}</strong> to <strong>{confirmMove.label}</strong>? A new port is allocated on the target and the runtime is re-created on the next start. Files carry over between local nodes that share the data directory; for remote nodes, restore a backup after migrating.</>
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setConfirmMove(null)}>Cancel</button>
              <button
                className="btn-primary"
                disabled={pending}
                onClick={async () => {
                  const m = confirmMove;
                  setConfirmMove(null);
                  await run(() => (m.kind === "user" ? reassignServer(m.server.id, m.targetId) : migrateServer(m.server.id, m.targetId)));
                }}
              >
                Confirm
              </button>
            </div>
          </>
        )}
      </Modal>
      <Modal open={!!cast} onClose={() => setCast(null)} title="Broadcast to node">
        {cast && (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => broadcastNode(cast.id, cast.text, cast.maintenance));
              if (r.ok) setCast(null);
            }}
          >
            <p className="text-sm text-text-secondary">Sent as <code>/say [Maintenance] …</code> to every running server on the node.</p>
            <select className="input" value={cast.id} onChange={(e) => setCast({ ...cast, id: e.target.value })} aria-label="Node">
              {nodes.map((n) => <option key={n.id} value={n.id}>{n.flag} {n.name}</option>)}
            </select>
            <textarea className="input min-h-20" maxLength={200} value={cast.text} onChange={(e) => setCast({ ...cast, text: e.target.value })} aria-label="Broadcast message" />
            <Toggle checked={cast.maintenance} onChange={(v) => setCast({ ...cast, maintenance: v })} label="Also put the node in maintenance mode" />
            <button className="btn-primary w-full" disabled={pending || !cast.id}><Megaphone className="h-4 w-4" /> Send broadcast</button>
          </form>
        )}
      </Modal>
      <Modal open={sayOpen !== null} onClose={() => setSayOpen(null)} title={`Broadcast to ${selectedIds.length} server(s)`}>
        {sayOpen !== null && (
          <form
            className="space-y-3"
            data-testid="bulk-say-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await bulk("say", sayOpen)) setSayOpen(null);
            }}
          >
            <p className="text-sm text-text-secondary">Sent as <code>/say …</code> to each selected server that is running; stopped servers are reported as failed.</p>
            <textarea className="input min-h-20" maxLength={200} value={sayOpen} onChange={(e) => setSayOpen(e.target.value)} aria-label="Broadcast message" data-testid="bulk-say-message" />
            <button className="btn-primary w-full" disabled={pending || !sayOpen.trim()}><MessageSquare className="h-4 w-4" /> Send to selected</button>
          </form>
        )}
      </Modal>
      <Modal open={!!suspendFor} onClose={() => setSuspendFor(null)} title={`Suspend ${suspendFor?.name ?? ""}?`}>
        {suspendFor && (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => adminSuspend(suspendFor.id, suspendFor.reason));
              if (r.ok) setSuspendFor(null);
            }}
          >
            <p className="text-sm text-text-secondary">The server is stopped immediately and its owner sees the reason below.</p>
            <input className="input" value={suspendFor.reason} onChange={(e) => setSuspendFor({ ...suspendFor, reason: e.target.value })} aria-label="Suspension reason" maxLength={200} />
            <button className="btn-danger w-full" disabled={pending}><Ban className="h-4 w-4" /> Suspend server</button>
          </form>
        )}
      </Modal>
      {isAdmin && <ImportModal open={importOpen} onClose={() => setImportOpen(false)} users={users} nodes={nodes} portPool={portPool} />}
      {edit && <EditModal server={edit} onClose={() => setEdit(null)} currency={currency} portPool={portPool} />}
    </div>
  );
}

const CSV_EXAMPLE = `name,numericIp,port,subdomain,ramGb,cpuCores,storageGb,software,version,ownerEmail,nodeId,containerId,pterodactylId,pterodactylUuid,countsTowardPool,monthlyPrice
Old Survival,203.0.113.10,25600,oldsurvival,4,2,40,PAPER,1.20.4,owner@example.invalid,,,,,false,0`;

const JSON_EXAMPLE = JSON.stringify(
  [{ name: "Old Survival", numericIp: "203.0.113.10", port: 25600, subdomain: "oldsurvival", ramGb: 4, cpuCores: 2, storageGb: 40, software: "PAPER", version: "1.20.4", ownerEmail: "owner@example.invalid", pterodactylUuid: null, countsTowardPool: false, monthlyPrice: 0 }],
  null,
  2,
);

/** Amber, wrapping advisory badge for the Field hint under a port input; null (no hint) when the port is inside the pool. */
function portWarning(port: number, view: PortPoolView, nodeId: string | null) {
  const text = outsidePoolWarning(port, view, nodeId);
  if (!text) return null;
  return (
    <span className="badge max-w-full items-start whitespace-normal !rounded-xl bg-status-pending/15 py-1 text-left leading-snug text-status-pending" role="status" data-testid="port-pool-warning">
      <AlertTriangle className="mt-px h-3 w-3 shrink-0" /> {text}
    </span>
  );
}

function ImportModal({ open, onClose, users, nodes, portPool }: { open: boolean; onClose: () => void; users: U[]; nodes: N[]; portPool: PortPoolView }) {
  const { run, pending } = useAction();
  const [tab, setTab] = useState<"single" | "bulk">("single");
  const [f, setF] = useState({
    name: "", numericIp: "", port: 0, subdomain: "", ramGb: 4, cpuCores: 2, storageGb: 20, software: "PAPER", version: "1.21.11", nodeId: "",
    containerId: "", pterodactylId: "", pterodactylUuid: "", ownerId: users[0]?.id ?? "", countsTowardPool: false, monthlyPrice: 0,
  });
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [text, setText] = useState("");
  const [results, setResults] = useState<{ row: number; name: string; ok: boolean; error?: string }[] | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open={open} onClose={onClose} title="Add existing server" wide>
      <Tabs tabs={[{ id: "single", label: "Single server" }, { id: "bulk", label: <span className="inline-flex items-center gap-1"><FileUp className="h-4 w-4" />Bulk import (CSV / JSON)</span> }]} value={tab} onChange={setTab} />
      {tab === "single" ? (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(() => importServer({ ...f, nodeId: f.nodeId || null, subdomain: f.subdomain || null, containerId: f.containerId || null, pterodactylId: f.pterodactylId || null, pterodactylUuid: f.pterodactylUuid || null }));
            if (r.ok) onClose();
          }}
        >
          <Field label="Server name"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} required /></Field>
          <Field label="Numeric IP"><input className="input font-mono" value={f.numericIp} onChange={(e) => set("numericIp", e.target.value)} required placeholder="203.0.113.10" /></Field>
          <Field label="Port" hint={portWarning(f.port, portPool, f.nodeId || null)}><input className="input font-mono" type="number" min={1} max={65535} value={f.port || ""} onChange={(e) => set("port", Number(e.target.value))} required /></Field>
          <Field label="Custom subdomain"><input className="input font-mono" value={f.subdomain} onChange={(e) => set("subdomain", e.target.value.toLowerCase())} placeholder="optional" /></Field>
          <Field label="RAM (GB)"><input className="input" type="number" min={1} value={f.ramGb} onChange={(e) => set("ramGb", Number(e.target.value))} /></Field>
          <Field label="vCPU"><input className="input" type="number" min={1} value={f.cpuCores} onChange={(e) => set("cpuCores", Number(e.target.value))} /></Field>
          <Field label="Storage (GB)"><input className="input" type="number" min={1} value={f.storageGb} onChange={(e) => set("storageGb", Number(e.target.value))} /></Field>
          <Field label="Software">
            <select className="input" value={f.software} onChange={(e) => set("software", e.target.value)}>
              {Object.entries(SOFTWARE_INFO).map(([k, v]) => <option key={k} value={k}>{v.label}{v.kind === "proxy" ? " (proxy, requires backend servers)" : ""}</option>)}
            </select>
          </Field>
          <Field label="Version"><input className="input" list="mc-versions" value={f.version} onChange={(e) => set("version", e.target.value)} /></Field>
          <datalist id="mc-versions">{JAVA_VERSIONS.map((v) => <option key={v} value={v} />)}</datalist>
          <Field label="Owner">
            <select className="input" value={f.ownerId} onChange={(e) => set("ownerId", e.target.value)}>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name ? `${u.name}, ${u.email}` : u.email}</option>)}
            </select>
          </Field>
          <Field label="Node">
            <select className="input" value={f.nodeId} onChange={(e) => set("nodeId", e.target.value)}>
              <option value="">- external -</option>
              {nodes.map((n) => <option key={n.id} value={n.id}>{n.flag} {n.name}</option>)}
            </select>
          </Field>
          <Field label="Monthly price (major units)"><input className="input" type="number" step="0.5" min={0} value={f.monthlyPrice} onChange={(e) => set("monthlyPrice", Number(e.target.value))} /></Field>
          <Field label="Docker container ID" hint="Links power/console to the local Docker engine"><input className="input font-mono text-xs" value={f.containerId} onChange={(e) => set("containerId", e.target.value)} /></Field>
          <Field label="Pterodactyl server ID"><input className="input font-mono text-xs" value={f.pterodactylId} onChange={(e) => set("pterodactylId", e.target.value)} /></Field>
          <Field label="Pterodactyl identifier" hint="Short UUID used by the client API"><input className="input font-mono text-xs" value={f.pterodactylUuid} onChange={(e) => set("pterodactylUuid", e.target.value)} /></Field>
          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle p-3">
            <Toggle checked={f.countsTowardPool} onChange={(v) => set("countsTowardPool", v)} label="Count this server against the local ZimaOS RAM / slot pool" />
            <button className="btn-primary" disabled={pending}>Import server</button>
          </div>
        </form>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-3">
            <select className="input !w-auto" value={format} onChange={(e) => setFormat(e.target.value as "csv" | "json")} aria-label="Format">
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
            <button className="btn-ghost btn-sm" onClick={() => setText(format === "csv" ? CSV_EXAMPLE : JSON_EXAMPLE)}>Insert example</button>
            <label className="btn-ghost btn-sm cursor-pointer">
              <FileUp className="h-3.5 w-3.5" /> Load file
              <input type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) { setText(await file.text()); setFormat(file.name.endsWith(".json") ? "json" : "csv"); } }} />
            </label>
          </div>
          <textarea className="input h-56 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={format === "csv" ? CSV_EXAMPLE : JSON_EXAMPLE} />
          <p className="text-xs text-text-secondary">Columns: name, numericIp, port, subdomain, ramGb, cpuCores, storageGb, software, version, ownerEmail or ownerId, nodeId, containerId, pterodactylId, pterodactylUuid, countsTowardPool (true/false), monthlyPrice.</p>
          <button
            className="btn-primary"
            disabled={pending || !text.trim()}
            onClick={async () => {
              const r = await run(() => bulkImportServers(text, format));
              if (r.ok && r.data) setResults(r.data.results);
            }}
          >
            Import all
          </button>
          {results && (
            <ul className="max-h-48 space-y-1 overflow-y-auto text-xs scrollbar-thin">
              {results.map((r) => (
                <li key={r.row} className={cn(r.ok ? "text-text-primary" : "text-status-offline")}>Row {r.row} · {r.name || "-"}: {r.ok ? "imported" : r.error}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

function EditModal({ server, onClose, currency, portPool }: { server: Row; onClose: () => void; currency: string; portPool: PortPoolView }) {
  const { run, pending } = useAction();
  const [f, setF] = useState({
    name: server.name, ramGb: server.ramGb, cpuCores: server.cpuCores, storageGb: server.storageGb, backupSlots: server.backupSlots, monthlyPrice: server.monthlyPrice / 100,
    countsTowardPool: server.countsTowardPool, numericIp: server.numericIp ?? "", port: server.port ?? 0, subdomain: server.subdomain ?? "", expiresAt: server.expiresAt?.slice(0, 10) ?? "",
  });
  return (
    <Modal open onClose={onClose} title={`Edit ${server.name}`} wide>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() =>
            adminEditServer(server.id, { ...f, monthlyPrice: Math.round(f.monthlyPrice * 100), numericIp: f.numericIp || null, port: f.port || null, subdomain: f.subdomain || null, expiresAt: f.expiresAt || null }),
          );
          if (r.ok) onClose();
        }}
      >
        <Field label="Name (permanent)" hint="The name and folder are locked after provisioning."><input className="input cursor-not-allowed opacity-70" value={f.name} readOnly data-testid="admin-edit-name" /></Field>
        <Field label="RAM (GB)"><input className="input" type="number" min={1} value={f.ramGb} onChange={(e) => setF({ ...f, ramGb: Number(e.target.value) })} /></Field>
        <Field label="vCPU"><input className="input" type="number" min={1} value={f.cpuCores} onChange={(e) => setF({ ...f, cpuCores: Number(e.target.value) })} /></Field>
        <Field label="Storage (GB)"><input className="input" type="number" min={1} value={f.storageGb} onChange={(e) => setF({ ...f, storageGb: Number(e.target.value) })} /></Field>
        <Field label="Backup slots"><input className="input" type="number" min={0} value={f.backupSlots} onChange={(e) => setF({ ...f, backupSlots: Number(e.target.value) })} /></Field>
        <Field label={`Monthly price (${currency})`}><input className="input" type="number" step="0.5" min={0} value={f.monthlyPrice} onChange={(e) => setF({ ...f, monthlyPrice: Number(e.target.value) })} /></Field>
        <Field label="Numeric IP"><input className="input font-mono" value={f.numericIp} onChange={(e) => setF({ ...f, numericIp: e.target.value })} /></Field>
        <Field label="Port" hint={portWarning(f.port, portPool, server.nodeId)}><input className="input font-mono" type="number" min={1} max={65535} value={f.port || ""} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} /></Field>
        <Field label="Subdomain"><input className="input font-mono" value={f.subdomain} onChange={(e) => setF({ ...f, subdomain: e.target.value.toLowerCase() })} /></Field>
        <Field label="Expires / renews on"><input className="input" type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field>
        <div className="sm:col-span-2 flex items-end"><Toggle checked={f.countsTowardPool} onChange={(v) => setF({ ...f, countsTowardPool: v })} label="Counts toward capacity pool" /></div>
        <div className="sm:col-span-3 flex justify-end"><button className="btn-primary" disabled={pending}>Save changes</button></div>
      </form>
    </Modal>
  );
}

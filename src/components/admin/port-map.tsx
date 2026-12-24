"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, CheckCircle2, ChevronDown, RefreshCw, Search } from "lucide-react";
import type { PortScan } from "@/lib/port-scan";
import type { PortClaim, PortSource } from "@/lib/port-scan-core";
import {
  buildPortEntries,
  filterPortEntries,
  rangeBarModel,
  sortPortEntries,
  splitReservedEntries,
  type PortEntry,
  type PortFilter,
  type PortSortKey,
  type RangeBarSide,
  type ServerInfo,
} from "@/lib/port-table";
import { listFreeCustomerPorts, switchServerPort } from "@/actions/network";
import { useAction } from "@/components/ui/use-action";
import { TimeAgo } from "@/components/time-ago";
import { cn } from "@/lib/utils";

const SOURCE_STYLE: Record<PortClaim["source"], string> = {
  database: "bg-bg-elevated text-text-secondary",
  crafty: "bg-bg-elevated text-text-secondary",
  docker: "bg-status-pending/15 text-status-pending",
};
const SOURCE_LABEL: Record<PortClaim["source"], string> = { database: "Website DB", crafty: "Crafty", docker: "Docker" };

function SourceBadges({ sources }: { sources: PortSource[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {sources.map((s) => (
        <span key={s} className={cn("badge", SOURCE_STYLE[s])}>{SOURCE_LABEL[s]}</span>
      ))}
    </span>
  );
}

function RangeRow({ label, side, tone, testId }: { label: string; side: RangeBarSide; tone: string; testId: string }) {
  return (
    <div data-testid={testId}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-medium text-text-primary">{label} <span className="font-mono tabular-nums text-text-secondary">{side.start}–{side.end}</span></span>
        <span className="tabular-nums text-text-secondary">{side.used} / {side.total} used · {side.free} free</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-bg-elevated" role="progressbar" aria-label={`${label} ports used`} aria-valuemin={0} aria-valuemax={side.total} aria-valuenow={side.used}>
        <div className={cn("h-full rounded-full transition-[width] duration-300", tone, side.pct >= 90 && "!bg-status-offline", side.pct >= 70 && side.pct < 90 && "!bg-status-pending")} style={{ width: `${side.pct}%` }} />
      </div>
    </div>
  );
}

function StatusPill({ e }: { e: PortEntry }) {
  if (e.status === "conflict") return <span className="badge bg-status-offline/15 text-status-offline">Conflict</span>;
  return <span className="badge bg-status-online/15 text-status-online">{e.serverStatus ? e.serverStatus.charAt(0) + e.serverStatus.slice(1).toLowerCase() : "Bound"}</span>;
}

function MoveControl({ serverId, onMoved }: { serverId: string; onMoved: () => void }) {
  const { run, pending } = useAction();
  const [options, setOptions] = useState<number[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    const r = await listFreeCustomerPorts(serverId);
    setBusy(false);
    const ports = r.ok && r.data ? r.data.ports : [];
    setOptions(ports);
    setChoice(String(ports[0] ?? ""));
  }
  if (options === null) {
    return <button className="btn-ghost btn-sm" disabled={busy} onClick={() => void open()} data-testid="port-move">{busy ? "Loading…" : "Move port"}</button>;
  }
  if (!options.length) return <span className="text-xs text-text-secondary">No free port</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <select className="input !w-auto !py-1 font-mono text-xs" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="New port" data-testid="port-move-select">
        {options.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
      <button
        className="btn-primary btn-sm"
        disabled={pending || !choice}
        data-testid="port-move-confirm"
        onClick={async () => {
          const r = await run(() => switchServerPort(serverId, Number(choice)), { refresh: false });
          if (r.ok) {
            setOptions(null);
            onMoved();
          }
        }}
      >
        Move
      </button>
      <button className="btn-ghost btn-sm" onClick={() => setOptions(null)}>Cancel</button>
    </span>
  );
}

const SORTS: { key: PortSortKey; label: string }[] = [
  { key: "port", label: "Port" },
  { key: "server", label: "Server" },
  { key: "owner", label: "Owner" },
  { key: "status", label: "Status" },
];

/** Range Bar + active-ports table for /admin/ports; `compact` = one-line summary + link. Fed by GET /api/admin/port-scan. */
export function PortMap({ initial, compact = false, info = {}, isAdmin = false }: { initial?: PortScan; compact?: boolean; info?: Record<string, ServerInfo>; isAdmin?: boolean }) {
  const router = useRouter();
  const [scan, setScan] = useState<PortScan | null>(initial ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PortFilter>({ query: "", source: "all", status: "all", zone: "all" });
  const [sort, setSort] = useState<{ key: PortSortKey; dir: "asc" | "desc" }>({ key: "port", dir: "asc" });
  const [showOther, setShowOther] = useState(false);

  const load = useCallback(async (refreshPage = false) => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/port-scan", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Scan failed");
      setScan(json as PortScan);
      setError(null);
      // The owner / status columns are server-rendered — refresh them so they match the new scan.
      if (refreshPage) router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);

  const model = useMemo(() => (scan ? rangeBarModel(scan) : null), [scan]);
  const conflicts = (scan?.rows ?? []).filter((r) => r.conflict);
  const entries = useMemo(() => (scan ? buildPortEntries(scan.rows, scan.pool, info) : []), [scan, info]);
  const split = useMemo(() => splitReservedEntries(entries), [entries]);
  const visible = useMemo(() => sortPortEntries(filterPortEntries(showOther ? entries : split.primary, filter), sort.key, sort.dir), [entries, split, showOther, filter, sort]);

  if (compact) {
    return (
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3" data-testid="port-summary">
        <div className="min-w-0">
          <h2 className="font-semibold text-text-primary">Customer ports {scan ? `${scan.pool.start}–${scan.pool.end}` : ""}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
            {scan && model ? (
              <>
                <span className="badge bg-bg-elevated text-text-primary tabular-nums">{model.usedLabel}</span>
                <span data-testid="next-free-port" className={cn("badge tabular-nums", scan.next ? "bg-bg-elevated text-text-primary" : "bg-status-offline/15 text-status-offline")}>{model.nextLabel}</span>
                <span className={cn("badge tabular-nums", conflicts.length ? "bg-status-offline/15 text-status-offline" : "bg-bg-elevated text-text-primary")}>
                  {conflicts.length ? `${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}` : "No conflicts"}
                </span>
              </>
            ) : (
              error ?? "Scanning…"
            )}
          </p>
        </div>
        <Link href="/admin/ports" className="btn-ghost btn-sm" data-testid="open-port-map">Open full port map <ArrowRight className="h-3.5 w-3.5" /></Link>
      </div>
    );
  }

  const toggleSort = (key: PortSortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  const SortIcon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  const actionFor = (e: PortEntry) =>
    isAdmin && e.zone === "customer" && e.serverId && e.sources.includes("database") ? <MoveControl serverId={e.serverId} onMoved={() => void load(true)} /> : null;

  return (
    <div className="space-y-4" data-testid="port-map">
      <div className="card card-pad space-y-4" data-testid="range-bar">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-text-primary">Customer port pool</h2>
            <p className="text-sm text-text-primary tabular-nums" data-testid="range-summary">
              {model ? model.summary : "Scanning…"}
              {scan && <span className="text-xs text-text-secondary"> · scanned <TimeAgo date={scan.scannedAt} /></span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span data-testid="next-free-port" className={cn("badge tabular-nums", scan?.next ? "bg-bg-elevated text-text-primary" : "bg-status-offline/15 text-status-offline")}>{model ? model.nextLabel : "Next free: …"}</span>
            <button className="btn-ghost btn-sm" data-testid="rescan-ports" disabled={loading} onClick={() => void load(true)}>
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Re-scan ports now
            </button>
          </div>
        </div>
        {model && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <RangeRow label="Java TCP" side={model.tcp} tone="bg-brand" testId="range-tcp" />
            <RangeRow label="Bedrock UDP" side={model.udp} tone="bg-accent-primary" testId="range-udp" />
          </div>
        )}
        {scan && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="badge bg-bg-elevated text-text-secondary">Website DB: on</span>
            <span className={cn("badge", scan.sources.crafty === "ok" ? "bg-bg-elevated text-text-secondary" : scan.sources.crafty === "error" ? "bg-status-offline/15 text-status-offline" : "bg-text-secondary/15 text-text-secondary")}>
              Crafty: {scan.sources.crafty === "ok" ? "scanned" : scan.sources.crafty === "error" ? "error" : "not connected"}
            </span>
            <span className={cn("badge", scan.sources.docker === "ok" ? "bg-status-pending/15 text-status-pending" : "bg-text-secondary/15 text-text-secondary")}>Docker: {scan.sources.docker === "ok" ? "scanned" : "not reachable"}</span>
          </div>
        )}
        {(error || scan?.errors.length) ? (
          <p className="rounded-xl border border-status-pending/30 bg-status-pending/15 px-3 py-2 text-xs text-status-pending">{[error, ...(scan?.errors ?? [])].filter(Boolean).join(" · ")}</p>
        ) : null}
      </div>

      <div className="card card-pad space-y-3" data-testid="active-ports">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-text-primary">Active ports <span className="text-sm font-normal text-text-secondary tabular-nums">({visible.length})</span></h3>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-44">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />
              <input className="input !ps-8 !py-1.5 text-sm" placeholder="Search port, server, owner" value={filter.query ?? ""} onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))} aria-label="Search ports" data-testid="port-search" />
            </label>
            <select className="input !w-auto !py-1.5 text-sm" value={filter.source ?? "all"} onChange={(e) => setFilter((f) => ({ ...f, source: e.target.value as PortFilter["source"] }))} aria-label="Source" data-testid="port-filter-source">
              <option value="all">All sources</option>
              <option value="database">Website DB</option>
              <option value="crafty">Crafty</option>
              <option value="docker">Docker</option>
            </select>
            <select className="input !w-auto !py-1.5 text-sm" value={filter.status ?? "all"} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as PortFilter["status"] }))} aria-label="Status" data-testid="port-filter-status">
              <option value="all">Any status</option>
              <option value="active">Active</option>
              <option value="conflict">Conflict</option>
            </select>
            <select className="input !w-auto !py-1.5 text-sm md:hidden" value={`${sort.key}:${sort.dir}`} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort({ key: key as PortSortKey, dir: dir as "asc" | "desc" }); }} aria-label="Sort by" data-testid="port-sort-mobile">
              {SORTS.flatMap((o) => [<option key={`${o.key}:asc`} value={`${o.key}:asc`}>{o.label} ↑</option>, <option key={`${o.key}:desc`} value={`${o.key}:desc`}>{o.label} ↓</option>])}
            </select>
          </div>
        </div>

        {/* Mobile: card list */}
        <ul className="space-y-2 md:hidden" data-testid="port-cards">
          {visible.map((e) => (
            <li key={e.key} className="rounded-xl border border-border-subtle bg-bg-inset p-3 text-sm" data-testid="port-row">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-semibold tabular-nums text-text-primary">{e.port}{e.bedrockPort ? <span className="text-text-secondary"> / {e.bedrockPort}</span> : <span className="ms-1 text-xs uppercase text-text-secondary">{e.protocol}</span>}</span>
                <StatusPill e={e} />
              </div>
              <div className="mt-1 min-w-0 truncate text-text-primary">{e.server}</div>
              <div className="min-w-0 truncate text-xs text-text-secondary">{e.owner ?? "Network / unassigned"}</div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><SourceBadges sources={e.sources} />{actionFor(e)}</div>
            </li>
          ))}
        </ul>

        {/* Desktop: table */}
        <div className="hidden table-scroll table-scroll-sticky md:block">
          <table className="data-table w-full text-sm">
            <thead>
              <tr>
                {SORTS.slice(0, 1).map((o) => (
                  <th key={o.key} aria-sort={sort.key === o.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                    <button className="inline-flex items-center gap-1" onClick={() => toggleSort(o.key)}>{o.label}{sort.key === o.key && <SortIcon className="h-3 w-3" />}</button>
                  </th>
                ))}
                <th>Bedrock</th>
                {SORTS.slice(1).map((o) => (
                  <th key={o.key} aria-sort={sort.key === o.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                    <button className="inline-flex items-center gap-1" onClick={() => toggleSort(o.key)}>{o.label}{sort.key === o.key && <SortIcon className="h-3 w-3" />}</button>
                  </th>
                ))}
                <th>Source</th>
                {isAdmin && <th className="text-end">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((e) => (
                <tr key={e.key} data-testid="port-row">
                  <td className="font-mono tabular-nums text-text-primary">{e.port}{!e.bedrockPort && <span className="ms-1 text-xs uppercase text-text-secondary">{e.protocol}</span>}</td>
                  <td className="font-mono tabular-nums text-text-secondary">{e.bedrockPort ?? "-"}</td>
                  <td className="max-w-[16rem] truncate text-text-primary">{e.server}</td>
                  <td className="max-w-[12rem] truncate text-text-secondary">{e.owner ?? "-"}</td>
                  <td><StatusPill e={e} /></td>
                  <td><SourceBadges sources={e.sources} /></td>
                  {isAdmin && <td className="text-end">{actionFor(e)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && <p className="py-4 text-center text-sm text-text-secondary" data-testid="ports-empty">{scan ? "No ports match." : "Scanning…"}</p>}

        <div data-testid="owner-ports">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-border-subtle px-3 py-2 coarse:min-h-11 text-start text-sm text-text-secondary hover:bg-bg-elevated"
            aria-expanded={showOther}
            onClick={() => setShowOther((v) => !v)}
            data-testid="toggle-other-containers"
          >
            <span>{showOther ? "Hide" : "Show"} other ZimaOS containers <span className="tabular-nums text-text-secondary">({split.other.length})</span></span>
            <ChevronDown className={cn("h-4 w-4 transition-transform", showOther && "rotate-180")} />
          </button>
          <p className="mt-1.5 text-xs text-text-secondary">Minecraft, Crafty and Panel ports (19132–25599, 3084) show by default; other owner-side containers stay collapsed. Customer ports live in {scan?.pool.start ?? 25600}–{scan?.pool.end ?? 25699}.</p>
        </div>
      </div>

      <div className="card card-pad space-y-3" data-testid="port-conflicts">
        <h3 className="flex items-center gap-2 font-semibold text-text-primary">
          {conflicts.length ? <AlertTriangle className="h-4 w-4 text-status-offline" /> : <CheckCircle2 className="h-4 w-4 text-text-primary" />} Conflict detector
        </h3>
        {conflicts.length ? (
          <ul className="space-y-2 text-sm">
            {conflicts.map((r) => (
              <li key={`${r.protocol}-${r.port}`} className="rounded-xl border border-status-offline/30 bg-status-offline/15 p-3">
                <div className="font-mono text-text-primary">{r.port} <span className="uppercase text-text-secondary">{r.protocol}</span></div>
                <div className="break-words text-xs text-status-offline">{r.claims.map((c) => `${c.label} (${SOURCE_LABEL[c.source]})`).join(" ⇄ ")}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-primary">{scan ? "No port is claimed by two different servers." : "…"}</p>
        )}
      </div>
    </div>
  );
}

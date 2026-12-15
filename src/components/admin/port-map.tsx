"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, RefreshCw } from "lucide-react";
import type { PortScan } from "@/lib/port-scan";
import type { PortClaim, PortRow } from "@/lib/port-scan-core";
import { TimeAgo } from "@/components/time-ago";
import { cn } from "@/lib/utils";

const SOURCE_STYLE: Record<PortClaim["source"], string> = {
  database: "bg-sky-500/15 text-sky-300",
  crafty: "bg-violet-500/15 text-violet-300",
  docker: "bg-amber-500/15 text-amber-300",
};
const SOURCE_LABEL: Record<PortClaim["source"], string> = { database: "Website DB", crafty: "Crafty", docker: "Docker" };

function SourceBadges({ claims }: { claims: PortClaim[] }) {
  const sources = [...new Set(claims.map((c) => c.source))];
  return (
    <span className="inline-flex flex-wrap gap-1">
      {sources.map((s) => (
        <span key={s} className={cn("badge", SOURCE_STYLE[s])}>{SOURCE_LABEL[s]}</span>
      ))}
    </span>
  );
}

function describe(row: PortRow | undefined, udp: PortRow | undefined): string {
  const claims = [...(row?.claims ?? []), ...(udp?.claims ?? [])];
  if (!claims.length) return "Free";
  return [...new Set(claims.map((c) => `${c.label} (${SOURCE_LABEL[c.source]}${c.protocol === "udp" ? ", UDP" : ""})`))].join(" · ");
}

/** Full map (100-cell pool grid + owner-reserved list + conflicts) for /admin/ports; `compact` = one-line summary + link. Fed by GET /api/admin/port-scan. */
export function PortMap({ initial, compact = false }: { initial?: PortScan; compact?: boolean }) {
  const [scan, setScan] = useState<PortScan | null>(initial ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/port-scan", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Scan failed");
      setScan(json as PortScan);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);

  const maps = useMemo(() => {
    const tcp = new Map<number, PortRow>();
    const udp = new Map<number, PortRow>();
    for (const r of scan?.rows ?? []) (r.protocol === "tcp" ? tcp : udp).set(r.port, r);
    return { tcp, udp };
  }, [scan]);

  const cells = useMemo(() => {
    if (!scan) return [];
    const out: number[] = [];
    for (let p = scan.pool.start; p <= scan.pool.end; p++) out.push(p);
    return out;
  }, [scan]);

  const owner = (scan?.rows ?? []).filter((r) => r.zone === "owner");
  const conflicts = (scan?.rows ?? []).filter((r) => r.conflict);
  const used = cells.filter((p) => maps.tcp.has(p)).length;
  const bedrockFor = (p: number) => (scan ? scan.pool.bedrockStart + (p - scan.pool.start) : p);

  if (compact) {
    const free = cells.length - used;
    return (
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3" data-testid="port-summary">
        <div className="min-w-0">
          <h2 className="font-bold text-white">Customer ports {scan ? `${scan.pool.start}–${scan.pool.end}` : ""}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            {scan ? (
              <>
                <span className="badge bg-white/10 text-zinc-200 tabular-nums">{free} free</span>
                <span data-testid="next-free-port" className={cn("badge tabular-nums", scan.next ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300")}>
                  {scan.next ? `Next free: ${scan.next.port}` : "No free port"}
                </span>
                <span className={cn("badge tabular-nums", conflicts.length ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300")}>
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

  return (
    <div className="space-y-4" data-testid="port-map">
      <div className="card card-pad space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white">Customer port pool {scan ? `${scan.pool.start}–${scan.pool.end}` : ""}</h2>
            <p className="text-xs text-zinc-400">
              {scan ? `${used} of ${cells.length} Java ports bound` : "Scanning…"}
              {scan && (
                <>
                  {" · scanned "}
                  <TimeAgo date={scan.scannedAt} />
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span data-testid="next-free-port" className={cn("badge", scan?.next ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300")}>
              {scan ? (scan.next ? `Next available customer port: ${scan.next.port} (Bedrock ${scan.next.bedrockPort})` : "No free customer port left") : "Next available customer port: …"}
            </span>
            <button className="btn-ghost btn-sm" data-testid="rescan-ports" disabled={loading} onClick={() => void load()}>
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Re-scan ports now
            </button>
          </div>
        </div>

        {scan && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="badge bg-sky-500/15 text-sky-300">Website DB: on</span>
            <span className={cn("badge", scan.sources.crafty === "ok" ? "bg-violet-500/15 text-violet-300" : scan.sources.crafty === "error" ? "bg-red-500/15 text-red-300" : "bg-zinc-500/15 text-zinc-400")}>
              Crafty: {scan.sources.crafty === "ok" ? "scanned" : scan.sources.crafty === "error" ? "error" : "not connected"}
            </span>
            <span className={cn("badge", scan.sources.docker === "ok" ? "bg-amber-500/15 text-amber-300" : "bg-zinc-500/15 text-zinc-400")}>Docker: {scan.sources.docker === "ok" ? "scanned" : "not reachable"}</span>
          </div>
        )}
        {(error || scan?.errors.length) ? (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{[error, ...(scan?.errors ?? [])].filter(Boolean).join(" · ")}</p>
        ) : null}

        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10" role="grid" aria-label="Customer port pool">
          {cells.map((p) => {
            const row = maps.tcp.get(p);
            const udp = maps.udp.get(bedrockFor(p));
            const conflict = !!row?.conflict || !!udp?.conflict;
            const occupied = !!row || !!udp;
            const text = `${p} — ${describe(row, udp)}`;
            return (
              <button
                key={p}
                type="button"
                data-testid={`port-cell-${p}`}
                data-state={conflict ? "conflict" : occupied ? "occupied" : "free"}
                title={text}
                aria-label={text}
                onMouseEnter={() => setHover(p)}
                onFocus={() => setHover(p)}
                onMouseLeave={() => setHover((h) => (h === p ? null : h))}
                onBlur={() => setHover((h) => (h === p ? null : h))}
                className={cn(
                  "rounded-md border px-1 py-2 text-center font-mono text-[11px] tabular-nums transition",
                  conflict ? "border-red-500/60 bg-red-500/20 text-red-200" : occupied ? "border-brand/40 bg-brand/15 text-brand" : "border-white/10 bg-white/[0.03] text-zinc-400 hover:border-emerald-400/50",
                )}
              >
                {String(p).slice(-2)}
              </button>
            );
          })}
        </div>
        <div className="min-h-5 text-xs text-zinc-300" aria-live="polite">
          {hover !== null ? <><span className="font-mono text-white">{hover}</span> — {describe(maps.tcp.get(hover), maps.udp.get(bedrockFor(hover)))}</> : <span className="text-zinc-500">Hover a cell to see which server uses it.</span>}
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-white/10 bg-white/[0.03]" /> Free</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-brand/40 bg-brand/15" /> Occupied</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-red-500/60 bg-red-500/20" /> Conflict</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card card-pad space-y-3" data-testid="owner-ports">
          <h3 className="font-bold text-white">Owner-reserved ports</h3>
          <p className="text-xs text-zinc-400">Below the customer pool (TCP &lt; {scan?.pool.start ?? 25600}, UDP &lt; {scan?.pool.bedrockStart ?? 19160}). Never handed to customers.</p>
          {owner.length ? (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-sm">
                <thead><tr><th>Port</th><th>Proto</th><th>Server</th><th>Source</th></tr></thead>
                <tbody>
                  {owner.map((r) => (
                    <tr key={`${r.protocol}-${r.port}`}>
                      <td className="font-mono tabular-nums text-white">{r.port}</td>
                      <td className="uppercase text-zinc-400">{r.protocol}</td>
                      <td className="min-w-0 truncate text-zinc-200">{[...new Set(r.claims.map((c) => c.label))].join(", ")}</td>
                      <td><SourceBadges claims={r.claims} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">{scan ? "No owner ports detected." : "…"}</p>
          )}
        </div>
        <div className="card card-pad space-y-3" data-testid="port-conflicts">
          <h3 className="flex items-center gap-2 font-bold text-white">
            {conflicts.length ? <AlertTriangle className="h-4 w-4 text-red-300" /> : <CheckCircle2 className="h-4 w-4 text-emerald-300" />} Conflict detector
          </h3>
          {conflicts.length ? (
            <ul className="space-y-2 text-sm">
              {conflicts.map((r) => (
                <li key={`${r.protocol}-${r.port}`} className="rounded-xl border border-red-500/30 bg-red-500/10 p-3">
                  <div className="font-mono text-white">{r.port} <span className="uppercase text-zinc-400">{r.protocol}</span></div>
                  <div className="text-xs text-red-200">{r.claims.map((c) => `${c.label} (${SOURCE_LABEL[c.source]})`).join(" ⇄ ")}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-emerald-300">{scan ? "No port is claimed by two different servers." : "…"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

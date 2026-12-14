"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Cpu, ExternalLink, EyeOff, Link2, MemoryStick, Play, RefreshCw, RotateCw, Skull, Square, Unlink, Users } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { Field, Modal, ProgressBar, Toggle } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { craftyPower, linkCraftyServer, unlinkCraftyServer } from "@/actions/admin/crafty";
import type { CraftyServer } from "@/lib/crafty-parse";
import { cn } from "@/lib/utils";

type LinkInfo = { serverId: string; staffOnly: boolean; monthlyPrice: number; owner: string };
type Feed = { mode: "live" | "mock"; servers: CraftyServer[]; error?: string; links: Record<string, LinkInfo> };
type U = { id: string; name: string | null; email: string };

function state(s: CraftyServer) {
  return s.crashed ? "CRASHED" : s.running ? "RUNNING" : "STOPPED";
}

export function CraftyMonitor({ viewerId, live, users, defaultIp, craftyUrl }: { viewerId: string; live: boolean; users: U[]; defaultIp: string; craftyUrl: string | null }) {
  const { run, pending } = useAction();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"ALL" | "RUNNING" | "STOPPED" | "CRASHED">("ALL");
  const [linking, setLinking] = useState<{ server: CraftyServer; staffOnly: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/crafty", { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to load");
      setFeed(await res.json());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const servers = feed?.servers ?? [];
  const counts = { RUNNING: 0, STOPPED: 0, CRASHED: 0 } as Record<string, number>;
  servers.forEach((s) => counts[state(s)]++);
  const shown = servers.filter((s) => filter === "ALL" || state(s) === filter);
  const players = servers.reduce((a, s) => a + s.players, 0);

  async function power(s: CraftyServer, action: "start" | "stop" | "restart" | "kill") {
    if (action === "kill" && !confirm(`Kill ${s.name}? Unsaved progress may be lost.`)) return;
    await run(() => craftyPower(s.id, action), { refresh: false });
    setTimeout(load, 600);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-white">Crafty Controller monitor</h1>
          <p className="text-sm text-zinc-400">Live view of every Crafty server, with power controls and tools to link servers to customers as you migrate billing here. Staff &amp; admins only.</p>
        </div>
        <div className="flex items-center gap-2">
          {craftyUrl && (
            <a className="btn-ghost btn-sm" href={craftyUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open Crafty</a>
          )}
          <button className="btn-ghost btn-sm" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
        </div>
      </div>

      {!live && (
        <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
          Demo mode — showing a simulated fleet. Set <code className="font-mono">CRAFTY_URL</code> and <code className="font-mono">CRAFTY_API_TOKEN</code> to connect your real Crafty Controller.
        </p>
      )}
      {(feed?.error || loadError) && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{feed?.error ?? loadError}</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { k: "ALL", label: "All servers", v: servers.length, c: "text-white" },
          { k: "RUNNING", label: "Running", v: counts.RUNNING, c: "text-emerald-300" },
          { k: "STOPPED", label: "Stopped", v: counts.STOPPED, c: "text-zinc-300" },
          { k: "CRASHED", label: "Crashed", v: counts.CRASHED, c: "text-red-300" },
        ].map((x) => (
          <button key={x.k} onClick={() => setFilter(x.k as typeof filter)} className={cn("card p-4 text-left transition", filter === x.k && "border-brand/60")}>
            <div className="text-xs uppercase tracking-wide text-zinc-400">{x.label}</div>
            <div className={cn("text-3xl font-black", x.c)}>{feed ? x.v : "—"}</div>
          </button>
        ))}
        <div className="card p-4">
          <div className="text-xs uppercase tracking-wide text-zinc-400">Players online</div>
          <div className="text-3xl font-black text-accent">{feed ? players : "—"}</div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {shown.map((s) => {
          const link = feed?.links[s.id];
          const st = state(s);
          return (
            <div key={s.id} data-testid="crafty-server" className={cn("card space-y-3 p-4", st === "CRASHED" && "border-red-500/40")}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-bold text-white">{s.name}</div>
                  <div className="truncate font-mono text-[11px] text-zinc-500">{s.version} · port {s.port ?? "—"} · {s.id.slice(0, 8)}</div>
                </div>
                <StatusBadge status={st} />
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400"><span className="inline-flex items-center gap-1"><Cpu className="h-3 w-3" /> CPU</span><span className="font-mono text-white">{s.cpuPercent}%</span></div>
                  <ProgressBar value={s.cpuPercent} max={100} />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400"><span className="inline-flex items-center gap-1"><MemoryStick className="h-3 w-3" /> RAM</span><span className="font-mono text-white">{(s.memMb / 1024).toFixed(1)} GB</span></div>
                  <ProgressBar value={s.memPercent} max={100} tone="accent" />
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Users className="h-3.5 w-3.5" /> {s.players}/{s.maxPlayers || "—"} players
                {s.playerNames.length > 0 && <span className="truncate text-zinc-300">· {s.playerNames.join(", ")}</span>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button className="btn-ghost btn-sm" disabled={pending || s.running} onClick={() => power(s, "start")}><Play className="h-3.5 w-3.5" /> Start</button>
                <button className="btn-ghost btn-sm" disabled={pending || !s.running} onClick={() => power(s, "restart")}><RotateCw className="h-3.5 w-3.5" /> Restart</button>
                <button className="btn-ghost btn-sm" disabled={pending || !s.running} onClick={() => power(s, "stop")}><Square className="h-3.5 w-3.5" /> Stop</button>
                <button className="btn-ghost btn-sm text-red-300" disabled={pending || (!s.running && !s.crashed)} onClick={() => power(s, "kill")}><Skull className="h-3.5 w-3.5" /></button>
              </div>
              <div className="border-t border-white/5 pt-3">
                {link ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {link.staffOnly ? (
                      <span className="badge bg-violet-500/15 text-violet-300"><EyeOff className="h-3 w-3" /> Staff Only (hidden from storefront)</span>
                    ) : (
                      <span className="badge bg-emerald-500/15 text-emerald-300"><Link2 className="h-3 w-3" /> Linked to {link.owner}</span>
                    )}
                    <Link className="btn-ghost btn-sm" href={`/dashboard/servers/${link.serverId}`}>Open panel</Link>
                    <button className="btn-ghost btn-sm" onClick={() => setLinking({ server: s, staffOnly: link.staffOnly })}>Edit</button>
                    <button className="btn-ghost btn-sm" onClick={() => confirm(`Unlink ${s.name}? It keeps running in Crafty.`) && run(() => unlinkCraftyServer(link.serverId), { refresh: false }).then(load)}>
                      <Unlink className="h-3.5 w-3.5" /> Unlink
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    <button className="btn-primary btn-sm" onClick={() => setLinking({ server: s, staffOnly: false })}><Link2 className="h-3.5 w-3.5" /> Link to customer</button>
                    <button className="btn-ghost btn-sm" onClick={() => setLinking({ server: s, staffOnly: true })}><EyeOff className="h-3.5 w-3.5" /> Mark Staff Only</button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {feed && !shown.length && <p className="text-sm text-zinc-500">No servers match.</p>}
      </div>

      {linking && (
        <LinkModal
          server={linking.server}
          staffOnly={linking.staffOnly}
          users={users}
          viewerId={viewerId}
          defaultIp={defaultIp}
          onClose={() => setLinking(null)}
          onSaved={() => {
            setLinking(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function LinkModal({ server, staffOnly: initialStaff, users, viewerId, defaultIp, onClose, onSaved }: { server: CraftyServer; staffOnly: boolean; users: U[]; viewerId: string; defaultIp: string; onClose: () => void; onSaved: () => void }) {
  const { run, pending } = useAction();
  const [f, setF] = useState({
    ownerId: initialStaff ? viewerId : (users.find((u) => u.id !== viewerId)?.id ?? viewerId),
    name: server.name,
    ramGb: Math.max(1, Math.round((server.memMb || 4096) / 1024 / (server.memPercent ? server.memPercent / 100 : 1)) || 4),
    monthlyPrice: 0,
    staffOnly: initialStaff,
    countsTowardPool: false,
    publicIp: defaultIp,
  });
  return (
    <Modal open onClose={onClose} title={f.staffOnly ? `Mark “${server.name}” as Staff Only` : `Link “${server.name}” to a customer`}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => linkCraftyServer({ craftyId: server.id, ...f, ownerId: f.staffOnly && !f.ownerId ? viewerId : f.ownerId }), { refresh: false });
          if (r.ok) onSaved();
        }}
      >
        <p className="text-xs text-zinc-400">The server stays in Crafty. Linking adds it to this panel so the owner sees it, gets billed from their wallet and can use power/console controls.</p>
        <Toggle checked={f.staffOnly} onChange={(v) => setF({ ...f, staffOnly: v, ownerId: v ? viewerId : f.ownerId })} label="Staff Only — internal server, hidden from the storefront, never uses a customer spot" />
        <Field label={f.staffOnly ? "Managed by" : "Customer"}>
          <select className="input" value={f.ownerId} onChange={(e) => setF({ ...f, ownerId: e.target.value })}>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name ? `${u.name} — ${u.email}` : u.email}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Display name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
          <Field label="RAM (GB)"><input className="input" type="number" min={1} value={f.ramGb} onChange={(e) => setF({ ...f, ramGb: Number(e.target.value) })} /></Field>
          <Field label="Monthly price (0 = not billed)"><input className="input" type="number" min={0} step="0.5" value={f.monthlyPrice} onChange={(e) => setF({ ...f, monthlyPrice: Number(e.target.value) })} disabled={f.staffOnly} /></Field>
          <Field label="Public IP shown to players"><input className="input font-mono" value={f.publicIp} onChange={(e) => setF({ ...f, publicIp: e.target.value })} /></Field>
        </div>
        <Toggle checked={f.countsTowardPool} onChange={(v) => setF({ ...f, countsTowardPool: v })} label="Counts against the local RAM / hosting-spot pool" />
        <button className="btn-primary w-full" disabled={pending}>{f.staffOnly ? "Mark Staff Only" : "Link server"}</button>
      </form>
    </Modal>
  );
}

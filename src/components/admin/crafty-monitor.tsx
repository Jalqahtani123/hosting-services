"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Cpu, ExternalLink, EyeOff, Link2, MemoryStick, Play, PlugZap, RefreshCw, RotateCw, Skull, Square, Terminal, Trash2, Unlink, Users } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Field, Modal, ProgressBar, Tabs, Toggle } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { craftyConsole, craftyPower, linkCraftyServer, linkCraftyToShowcase, unlinkCraftyServer } from "@/actions/admin/crafty";
import type { CraftyServer } from "@/lib/crafty-parse";
import type { CraftyFeed } from "@/lib/crafty-feed";
import { adminDeleteServerRecordAction } from "@/actions/admin/servers";
import { PortMap } from "./port-map";
import { TimeAgo } from "@/components/time-ago";
import { cn } from "@/lib/utils";

type U = { id: string; name: string | null; email: string };

function state(s: CraftyServer) {
  return s.crashed ? "CRASHED" : s.running ? "RUNNING" : "STOPPED";
}

function CraftySetupCard() {
  return (
    <div className="card card-pad space-y-3" data-testid="crafty-setup-card">
      <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary"><PlugZap className="h-5 w-5 text-text-primary" /> Connect Crafty Controller</h2>
      <p className="text-sm text-text-secondary">
        Crafty Controller is not connected, so there is nothing to show yet. Customer servers on Crafty nodes are created and managed through its API, add these variables to the panel&apos;s environment and restart it:
      </p>
      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        <li className="rounded-xl bg-bg-elevated p-3"><code className="font-mono text-text-primary">CRAFTY_URL</code><div className="text-xs text-text-secondary">Address of Crafty, e.g. https://&lt;crafty-host&gt;:8443</div></li>
        <li className="rounded-xl bg-bg-elevated p-3"><code className="font-mono text-text-primary">CRAFTY_API_TOKEN</code><div className="text-xs text-text-secondary">Crafty → your user → API Keys (full access)</div></li>
        <li className="rounded-xl bg-bg-elevated p-3"><code className="font-mono text-text-primary">CRAFTY_ALLOW_SELF_SIGNED_TLS=true</code><div className="text-xs text-text-secondary">Needed for Crafty&apos;s default self-signed certificate</div></li>
        <li className="rounded-xl bg-bg-elevated p-3"><code className="font-mono text-text-primary">CRAFTY_SERVERS_DIR</code><div className="text-xs text-text-secondary">Optional: Crafty&apos;s servers folder mounted here (enables binary files, world tools, SFTP, local backups)</div></li>
      </ul>
      <a className="btn-ghost btn-sm w-fit" href="https://docs.craftycontrol.com/pages/getting-started/" target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Crafty documentation</a>
    </div>
  );
}

export function CraftyMonitor({ viewerId, users, defaultIp, craftyUrl }: { viewerId: string; users: U[]; defaultIp: string; craftyUrl: string | null }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [feed, setFeed] = useState<CraftyFeed | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<"customer" | "owner">("customer");
  const [filter, setFilter] = useState<"ALL" | "RUNNING" | "STOPPED" | "CRASHED">("ALL");
  const [linking, setLinking] = useState<{ server: CraftyServer; staffOnly: boolean } | null>(null);
  const [consoleFor, setConsoleFor] = useState<CraftyServer | null>(null);
  const [slugFor, setSlugFor] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/crafty", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load");
      setFeed(json as CraftyFeed);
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

  if (feed?.mode === "unconfigured") {
    return (
      <div className="space-y-5">
        <Header craftyUrl={null} onRefresh={load} />
        <CraftySetupCard />
        <PortMap compact />
      </div>
    );
  }

  const customer = feed?.customer ?? [];
  const owner = feed?.owner ?? [];
  const all = [...customer.map((c) => c.crafty), ...owner];
  const counts = { RUNNING: 0, STOPPED: 0, CRASHED: 0 } as Record<string, number>;
  all.forEach((s) => counts[state(s)]++);
  const players = all.reduce((a, s) => a + s.players, 0);
  const can = feed?.can ?? { control: false, kill: false, link: false, showcase: false };
  const match = (s: CraftyServer) => filter === "ALL" || state(s) === filter;

  async function power(s: CraftyServer, action: "start" | "stop" | "restart" | "kill") {
    if (action === "kill" && !(await confirm({ title: `Kill ${s.name}?`, body: "The process is force-stopped. Unsaved progress may be lost.", confirmLabel: "Kill server", typed: s.name }))) return;
    await run(() => craftyPower(s.id, action), { refresh: false });
    setTimeout(load, 600);
  }

  async function unlink(serverId: string, name: string) {
    if (!(await confirm({ title: `Unlink “${name}” from the website?`, body: "The website record is retired and the customer loses access to it here. The server itself keeps running in Crafty and is not deleted.", confirmLabel: "Unlink server", typed: name }))) return;
    await run(() => unlinkCraftyServer(serverId), { refresh: false });
    setTimeout(load, 400);
  }

  async function deleteRecord(serverId: string, name: string) {
    if (!(await confirm({ title: `Delete the record for “${name}”?`, body: "Permanently removes this server's website record, its Cloudflare DNS records and its port. The matching Crafty server is also deleted (already-gone is fine). This cannot be undone.", confirmLabel: "Delete record", typed: name }))) return;
    await run(() => adminDeleteServerRecordAction(serverId, name), { refresh: false });
    setTimeout(load, 400);
  }

  const card = (s: CraftyServer, children?: React.ReactNode) => {
    const st = state(s);
    return (
      <div key={s.id} data-testid="crafty-server" className={cn("card min-w-0 space-y-3 p-4", st === "CRASHED" && "border-status-offline/30")}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-semibold text-text-primary">{s.name}</div>
            <div className="truncate font-mono text-[11px] text-text-secondary">{s.version} · port {s.port ?? "-"}</div>
          </div>
          <StatusBadge status={st} />
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <div className="mb-1 flex justify-between text-text-secondary"><span className="inline-flex items-center gap-1"><Cpu className="h-3 w-3" /> CPU</span><span className="font-mono text-text-primary">{s.cpuPercent}%</span></div>
            <ProgressBar value={s.cpuPercent} max={100} />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-text-secondary"><span className="inline-flex items-center gap-1"><MemoryStick className="h-3 w-3" /> RAM</span><span className="font-mono text-text-primary">{(s.memMb / 1024).toFixed(1)} GB</span></div>
            <ProgressBar value={s.memPercent} max={100} tone="accent" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <Users className="h-3.5 w-3.5 shrink-0" /> {s.players}/{s.maxPlayers || "-"} players
          {s.playerNames.length > 0 && <span className="truncate text-text-secondary">· {s.playerNames.join(", ")}</span>}
        </div>
        {can.control && (
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-ghost btn-sm" disabled={pending || s.running} onClick={() => power(s, "start")}><Play className="h-3.5 w-3.5" /> Start</button>
            <button className="btn-ghost btn-sm" disabled={pending || !s.running} onClick={() => power(s, "restart")}><RotateCw className="h-3.5 w-3.5" /> Restart</button>
            <button className="btn-ghost btn-sm" disabled={pending || !s.running} onClick={() => power(s, "stop")}><Square className="h-3.5 w-3.5" /> Stop</button>
            {can.kill && <button className="btn-ghost btn-sm text-status-offline" disabled={pending || (!s.running && !s.crashed)} onClick={() => power(s, "kill")} aria-label="Kill"><Skull className="h-3.5 w-3.5" /></button>}
            <button className="btn-ghost btn-sm" disabled={!s.running} onClick={() => setConsoleFor(s)}><Terminal className="h-3.5 w-3.5" /> Console</button>
          </div>
        )}
        {children && <div className="border-t border-border-subtle pt-3">{children}</div>}
      </div>
    );
  };

  const linkButtons = (s: CraftyServer) =>
    can.link ? (
      <div className="flex flex-wrap gap-1.5">
        <button className="btn-primary btn-sm" onClick={() => setLinking({ server: s, staffOnly: false })}><Link2 className="h-3.5 w-3.5" /> Link to customer</button>
        <button className="btn-ghost btn-sm" onClick={() => setLinking({ server: s, staffOnly: true })}><EyeOff className="h-3.5 w-3.5" /> Mark Staff Only</button>
      </div>
    ) : null;

  return (
    <div className="space-y-5">
      <Header craftyUrl={craftyUrl} onRefresh={load} />
      {(feed?.error || loadError) && <p className="rounded-xl border border-status-offline/30 bg-status-offline/15 px-4 py-3 text-sm text-status-offline">{feed?.error ?? loadError}</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { k: "ALL", label: "All servers", v: all.length, c: "text-text-primary" },
          { k: "RUNNING", label: "Running", v: counts.RUNNING, c: "text-status-online" },
          { k: "STOPPED", label: "Stopped", v: counts.STOPPED, c: "text-text-secondary" },
          { k: "CRASHED", label: "Crashed", v: counts.CRASHED, c: "text-status-offline" },
        ].map((x) => (
          <button key={x.k} onClick={() => setFilter(x.k as typeof filter)} className={cn("card p-4 text-left transition", filter === x.k && "border-border-strong")}>
            <div className="text-xs uppercase tracking-wide text-text-secondary">{x.label}</div>
            <div className={cn("text-3xl font-semibold tabular-nums", x.c)}>{feed ? x.v : "-"}</div>
          </button>
        ))}
        <div className="card p-4">
          <div className="text-xs uppercase tracking-wide text-text-secondary">Players online</div>
          <div className="text-3xl font-semibold tabular-nums text-accent-primary">{feed ? players : "-"}</div>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: "customer", label: <span data-testid="tab-customer">Customer dedicated servers (25600+) · {customer.length}</span> },
          { id: "owner", label: <span data-testid="tab-owner">Owner / network servers (&lt; 25600) · {owner.length}</span> },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "customer" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {customer.filter((c) => match(c.crafty)).map(({ crafty: s, site }) =>
            card(
              s,
              site ? (
                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-text-primary">{site.name}</div>
                      <div className="truncate text-text-secondary">{site.owner}</div>
                    </div>
                    <span className="badge bg-bg-elevated text-text-primary">{site.plan}</span>
                  </div>
                  {site.vcpu.state === "enforced" && <span className="badge bg-bg-elevated text-text-primary" data-testid="vcpu-enforced">vCPU Enforced ({site.vcpu.vcpu} vCPU)</span>}
                  {site.vcpu.state === "not-enforced" && <span className="badge bg-status-pending/15 text-status-pending" data-testid="vcpu-not-enforced" title="The stored startup command has no matching -XX:ActiveProcessorCount flag.">vCPU not enforced</span>}
                  <div className="text-text-secondary">{site.staffOnly ? "Staff only, not billed" : site.expiresAt ? <>Expires <TimeAgo date={site.expiresAt} /></> : "No expiry"}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <Link className="btn-ghost btn-sm w-fit" href={`/dashboard/servers/${site.serverId}`}>Open website control panel</Link>
                    {can.link && (
                      <button className="btn-ghost btn-sm w-fit hover:!text-status-offline" disabled={pending} data-testid={`unlink-${site.serverId}`} onClick={() => unlink(site.serverId, site.name)}>
                        <Unlink className="h-3.5 w-3.5" /> Unlink
                      </button>
                    )}
                    {can.link && site.external && (
                      <button className="btn-ghost btn-sm w-fit text-status-offline" disabled={pending} data-testid={`delete-record-${site.serverId}`} onClick={() => deleteRecord(site.serverId, site.name)}>
                        <Trash2 className="h-3.5 w-3.5" /> Delete record
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-status-pending">Not matched to a website server.</p>
                  {linkButtons(s)}
                </div>
              ),
            ),
          )}
          {feed && !customer.some((c) => match(c.crafty)) && <p className="text-sm text-text-secondary">No customer servers match.</p>}
        </div>
      )}

      {tab === "owner" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {owner.filter(match).map((s) =>
            card(
              s,
              <div className="space-y-3">
                {can.showcase && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select className="input min-w-0 flex-1 !py-1.5 text-xs" aria-label="Network showcase" value={slugFor[s.id] ?? s.showcaseSlug ?? ""} onChange={(e) => setSlugFor({ ...slugFor, [s.id]: e.target.value })}>
                      <option value="">Choose showcase card…</option>
                      {(feed?.showcases ?? []).map((sc) => <option key={sc.slug} value={sc.slug}>{sc.name}</option>)}
                    </select>
                    <button
                      className="btn-primary btn-sm"
                      data-testid="link-showcase"
                      disabled={pending || !(slugFor[s.id] ?? s.showcaseSlug)}
                      onClick={() => run(() => linkCraftyToShowcase(s.id, slugFor[s.id] ?? s.showcaseSlug ?? null), { refresh: false }).then(load)}
                    >
                      Link to network showcase
                    </button>
                    {s.showcaseSlug && <button className="btn-ghost btn-sm" onClick={() => run(() => linkCraftyToShowcase(s.id, null), { refresh: false }).then(load)}>Unlink</button>}
                  </div>
                )}
                {linkButtons(s)}
              </div>,
            ),
          )}
          {feed && !owner.some(match) && <p className="text-sm text-text-secondary">No owner servers match.</p>}
        </div>
      )}

      <PortMap compact />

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
      {consoleFor && <ConsoleModal server={consoleFor} onClose={() => setConsoleFor(null)} />}
    </div>
  );
}

function Header({ craftyUrl, onRefresh }: { craftyUrl: string | null; onRefresh: () => void }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="display text-2xl">Crafty Controller monitor</h1>
        <p className="text-sm text-text-secondary">Live view of customer dedicated servers and your own network servers. Power and console need the &ldquo;control Crafty servers&rdquo; permission.</p>
      </div>
      <div className="flex items-center gap-2">
        {craftyUrl && <a className="btn-ghost btn-sm" href={craftyUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open Crafty</a>}
        <button className="btn-ghost btn-sm" onClick={onRefresh}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
      </div>
    </div>
  );
}

function ConsoleModal({ server, onClose }: { server: CraftyServer; onClose: () => void }) {
  const { run, pending } = useAction();
  const [cmd, setCmd] = useState("");
  return (
    <Modal open onClose={onClose} title={`Console, ${server.name}`}>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => craftyConsole(server.id, cmd), { refresh: false });
          if (r.ok) setCmd("");
        }}
      >
        <input className="input min-w-0 flex-1 font-mono" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="say Hello" aria-label="Console command" autoFocus />
        <button className="btn-primary" disabled={pending || !cmd.trim()}>Send</button>
      </form>
    </Modal>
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
        <p className="text-xs text-text-secondary">The server stays in Crafty. Linking adds it to this panel so the owner sees it, gets billed from their wallet and can use power/console controls.</p>
        <Toggle checked={f.staffOnly} onChange={(v) => setF({ ...f, staffOnly: v, ownerId: v ? viewerId : f.ownerId })} label="Staff Only, internal server, hidden from the storefront, never uses a customer spot" />
        <Field label={f.staffOnly ? "Managed by" : "Customer"}>
          <select className="input" value={f.ownerId} onChange={(e) => setF({ ...f, ownerId: e.target.value })}>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name ? `${u.name}, ${u.email}` : u.email}</option>)}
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

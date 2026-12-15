"use client";

import { GrowthSettingsCard, type GrowthSettings } from "./growth-settings";
import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { PurgeDemoCard } from "./purge-demo";
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Megaphone, Plus, Save, Send, Trash2, XCircle, Ticket, Pencil } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { Field, Modal, ProgressBar, Tabs, Toggle } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { broadcastNode, deleteNode, deletePromo, saveNode, savePromo } from "@/actions/admin/ops";
import { PortMap } from "./port-map";
import { DRIFT_LABEL } from "@/lib/dns-drift";
import type { DnsDriftReport } from "@/lib/dns";
import { repairAllDns, runDnsDriftScan } from "@/actions/admin/ops";
import { saveWebhooks, testWebhook } from "@/actions/admin/core";
import { formatMoney } from "@/lib/money";
import { cn, shortDate } from "@/lib/utils";

type NodeRow = {
  id?: string; name: string; region: string; flag: string; publicIp: string; internalHost: string | null; provisioner: "MOCK" | "DOCKER" | "PTERODACTYL" | "CRAFTY" | "EXTERNAL";
  externalRef: string | null; maxSlots: number; maxRamGb: number; portRangeFrom: number; portRangeTo: number; status: "ONLINE" | "MAINTENANCE" | "OFFLINE";
  usedSlots?: number; usedRamGb?: number;
};
type Promo = { id?: string; code: string; type: "PERCENT" | "FIXED"; value: number; maxUses: number | null; uses?: number; expiresAt: string | null; active: boolean };
type Webhooks = { webhookSignups: string; webhookTopups: string; webhookOrders: string; webhookTickets: string; webhookBilling: string };

const FLAGS = ["🇶🇦", "🇸🇦", "🇦🇪", "🇰🇼", "🇧🇭", "🇴🇲", "🇩🇪", "🇫🇷", "🇬🇧", "🇺🇸", "🇸🇬", "🏠"];

function DnsDriftCard({ cloudflare }: { cloudflare: boolean }) {
  const { run, pending } = useAction();
  const [report, setReport] = useState<DnsDriftReport | null>(null);
  async function scan() {
    const r = await run(() => runDnsDriftScan(), { refresh: false, silent: true });
    if (r.ok && r.data) setReport(r.data);
  }
  const off = !cloudflare || (report !== null && !report.configured);
  return (
    <div className="card card-pad space-y-3" data-testid="dns-drift">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-white">DNS drift detector</h2>
          <p className="text-xs text-zinc-400">Compares every server&apos;s subdomain in the database with the A + SRV records in Cloudflare.</p>
        </div>
        {!off && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost btn-sm" data-testid="dns-scan" disabled={pending} onClick={() => void scan()}>{report ? "Re-scan" : "Scan DNS now"}</button>
            <button
              className="btn-primary btn-sm"
              data-testid="dns-repair-all"
              disabled={pending || !report?.rows.length}
              onClick={async () => {
                if (!confirm(`Re-sync DNS for ${new Set(report!.rows.filter((r) => r.serverId).map((r) => r.serverId)).size} server(s) and remove orphan records?`)) return;
                const r = await run(() => repairAllDns(), { refresh: false });
                if (r.ok && r.data) setReport(r.data);
              }}
            >
              Repair all
            </button>
          </div>
        )}
      </div>
      {off ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200" data-testid="dns-off">DNS automation is off — set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID to enable it.</p>
      ) : report ? (
        report.rows.length ? (
          <div className="overflow-x-auto">
            <table className="data-table w-full text-sm">
              <thead><tr><th>Problem</th><th>Server</th><th>Host</th><th>Detail</th></tr></thead>
              <tbody>
                {report.rows.map((r, i) => (
                  <tr key={`${r.kind}-${r.recordId ?? r.serverId}-${i}`} data-testid="dns-drift-row">
                    <td><span className={cn("badge", r.kind === "orphan" ? "bg-zinc-500/15 text-zinc-300" : "bg-red-500/15 text-red-300")}>{DRIFT_LABEL[r.kind]}</span></td>
                    <td className="text-zinc-200">{r.serverName ?? "—"}</td>
                    <td className="font-mono text-xs text-zinc-300">{r.host}</td>
                    <td className="text-xs text-zinc-400">{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-emerald-300">All {report.checked} server record(s) match Cloudflare.</p>
        )
      ) : (
        <p className="text-sm text-zinc-500">Not scanned yet.</p>
      )}
    </div>
  );
}

export function Operations({ currency, env, nodes, promos, webhooks, growth }: { currency: string; env: { mode: string; docker: boolean; pterodactyl: boolean; integrations: Record<string, boolean> }; nodes: NodeRow[]; promos: Promo[]; webhooks: Webhooks; growth: GrowthSettings }) {
  const [tab, setTab] = useState<"nodes" | "promos" | "growth" | "webhooks">("nodes");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-white">Operations</h1>
          <p className="text-sm text-zinc-400">Host nodes, promo codes, referrals & promo bar, alerts and Discord notifications.</p>
        </div>
        <Link href="/admin/tickets" className="btn-ghost"><Ticket className="h-4 w-4" /> Support & top-up desk</Link>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="badge bg-white/10 text-zinc-200">PROVISIONER_MODE = {env.mode}</span>
        <span className={cn("badge", env.docker ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-500/15 text-zinc-400")}>{env.docker ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />} Docker Engine {env.docker ? "reachable" : "not reachable"}</span>
        <span className={cn("badge", env.pterodactyl ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-500/15 text-zinc-400")}>{env.pterodactyl ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />} Pterodactyl {env.pterodactyl ? "configured" : "not configured"}</span>
        {Object.entries(env.integrations).map(([k, on]) => (
          <span key={k} data-testid="integration-badge" className={cn("badge", on ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-500/15 text-zinc-400")}>{on ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />} {k} {on ? "on" : "off"}</span>
        ))}
      </div>
      <Tabs tabs={[{ id: "nodes", label: "Nodes" }, { id: "promos", label: "Promo codes" }, { id: "growth", label: "Growth & alerts" }, { id: "webhooks", label: "Discord webhooks" }]} value={tab} onChange={setTab} />
      {tab === "nodes" && (
        <>
          <PortMap />
          <DnsDriftCard cloudflare={env.integrations["Cloudflare DNS"] === true} />
          <Nodes nodes={nodes} />
        </>
      )}
      {tab === "promos" && <Promos promos={promos} currency={currency} />}
      {tab === "growth" && <GrowthSettingsCard initial={growth} currency={currency} codes={promos.filter((p) => p.active).map((p) => p.code)} />}
      {tab === "webhooks" && <WebhookForm initial={webhooks} />}
      <PurgeDemoCard />
    </div>
  );
}

function Nodes({ nodes }: { nodes: NodeRow[] }) {
  const { run, pending } = useAction();
  const [edit, setEdit] = useState<NodeRow | null>(null);
  const [cast, setCast] = useState<{ id: string; name: string; text: string; maintenance: boolean } | null>(null);
  return (
    <>
      <div className="flex justify-end">
        <button className="btn-primary" onClick={() => setEdit({ name: "", region: "Doha, Qatar", flag: "🇶🇦", publicIp: "", internalHost: null, provisioner: "DOCKER", externalRef: null, maxSlots: 10, maxRamGb: 24, portRangeFrom: 25565, portRangeTo: 25665, status: "ONLINE" })}>
          <Plus className="h-4 w-4" /> Add node
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {nodes.map((n) => (
          <div key={n.id} className="card card-pad space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-lg font-bold text-white">{n.flag} {n.name}</div>
                <div className="text-xs text-zinc-400">{n.region} · {n.provisioner} · <span className="font-mono">{n.publicIp}</span></div>
              </div>
              <StatusBadge status={n.status} />
            </div>
            <div className="text-xs text-zinc-400">Slots {n.usedSlots}/{n.maxSlots}</div>
            <ProgressBar value={n.usedSlots ?? 0} max={n.maxSlots || 1} />
            <div className="text-xs text-zinc-400">RAM {n.usedRamGb}/{n.maxRamGb} GB</div>
            <ProgressBar value={n.usedRamGb ?? 0} max={n.maxRamGb || 1} tone="accent" />
            <div className="text-xs text-zinc-500">Ports {n.portRangeFrom}–{n.portRangeTo}</div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost btn-sm" onClick={() => setEdit(n)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
              <button className="btn-ghost btn-sm" onClick={() => run(() => saveNode({ ...n, status: n.status === "ONLINE" ? "MAINTENANCE" : "ONLINE" }))}>{n.status === "ONLINE" ? "Set maintenance" : "Set online"}</button>
              <button className="btn-ghost btn-sm" onClick={() => setCast({ id: n.id!, name: n.name, text: "Node rebooting in 5 minutes for maintenance — please find a safe spot and log off. Back shortly!", maintenance: n.status === "ONLINE" })}><Megaphone className="h-3.5 w-3.5" /> Broadcast</button>
              <button className="btn-ghost btn-sm hover:!text-red-300" onClick={() => confirm(`Delete node ${n.name}?`) && run(() => deleteNode(n.id!))}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        ))}
      </div>
      <Modal open={!!cast} onClose={() => setCast(null)} title={`Broadcast to ${cast?.name ?? ""}`}>
        {cast && (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => broadcastNode(cast.id, cast.text, cast.maintenance));
              if (r.ok) setCast(null);
            }}
          >
            <p className="text-sm text-zinc-400">Sent as <code>/say [Maintenance] …</code> to every running server on this node.</p>
            <div className="flex flex-wrap gap-1.5">
              {["Node rebooting in 5 minutes for maintenance — please find a safe spot and log off. Back shortly!", "Node rebooting in 1 minute — log off now to avoid losing progress.", "Maintenance finished — thanks for your patience!"].map((t) => (
                <button type="button" key={t} className="rounded-full border border-white/10 px-2 py-0.5 text-xs text-zinc-300 hover:border-brand" onClick={() => setCast({ ...cast, text: t })}>{t.slice(0, 32)}…</button>
              ))}
            </div>
            <textarea className="input min-h-20" maxLength={200} value={cast.text} onChange={(e) => setCast({ ...cast, text: e.target.value })} aria-label="Broadcast message" />
            <Toggle checked={cast.maintenance} onChange={(v) => setCast({ ...cast, maintenance: v })} label="Also put the node in maintenance mode (new orders skip it, status page shows maintenance)" />
            <button className="btn-primary w-full" disabled={pending}><Megaphone className="h-4 w-4" /> Send broadcast</button>
          </form>
        )}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.name}` : "Add node"} wide>
        {edit && (
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => saveNode({ id: edit.id, name: edit.name, region: edit.region, flag: edit.flag, publicIp: edit.publicIp, internalHost: edit.internalHost, provisioner: edit.provisioner, externalRef: edit.externalRef, maxSlots: edit.maxSlots, maxRamGb: edit.maxRamGb, portRangeFrom: edit.portRangeFrom, portRangeTo: edit.portRangeTo, status: edit.status }));
              if (r.ok) setEdit(null);
            }}
          >
            <Field label="Name"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
            <Field label="Region"><input className="input" value={edit.region} onChange={(e) => setEdit({ ...edit, region: e.target.value })} required /></Field>
            <Field label="Flag">
              <div className="flex gap-1">
                <input className="input w-16 text-center" value={edit.flag} onChange={(e) => setEdit({ ...edit, flag: e.target.value })} />
                <select className="input" value="" onChange={(e) => e.target.value && setEdit({ ...edit, flag: e.target.value })} aria-label="Pick flag">
                  <option value="">Pick…</option>
                  {FLAGS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </div>
            </Field>
            <Field label="Public IP"><input className="input font-mono" value={edit.publicIp} onChange={(e) => setEdit({ ...edit, publicIp: e.target.value })} required /></Field>
            <Field label="Internal host"><input className="input font-mono" value={edit.internalHost ?? ""} onChange={(e) => setEdit({ ...edit, internalHost: e.target.value || null })} placeholder="optional" /></Field>
            <Field label="Backend">
              <select className="input" value={edit.provisioner} onChange={(e) => setEdit({ ...edit, provisioner: e.target.value as NodeRow["provisioner"] })}>
                <option value="DOCKER">Docker (local itzg containers)</option>
                <option value="PTERODACTYL">Pterodactyl / Pelican</option>
                <option value="MOCK">Mock (simulation)</option>
                <option value="EXTERNAL">External (listing only)</option>
              </select>
            </Field>
            <Field label="Max server slots"><input className="input" type="number" min={0} value={edit.maxSlots} onChange={(e) => setEdit({ ...edit, maxSlots: Number(e.target.value) })} /></Field>
            <Field label="Max RAM (GB)"><input className="input" type="number" min={0} value={edit.maxRamGb} onChange={(e) => setEdit({ ...edit, maxRamGb: Number(e.target.value) })} /></Field>
            <Field label="Pterodactyl location ID"><input className="input" value={edit.externalRef ?? ""} onChange={(e) => setEdit({ ...edit, externalRef: e.target.value || null })} placeholder="for remote nodes" /></Field>
            <Field label="Port range from"><input className="input" type="number" value={edit.portRangeFrom} onChange={(e) => setEdit({ ...edit, portRangeFrom: Number(e.target.value) })} /></Field>
            <Field label="Port range to"><input className="input" type="number" value={edit.portRangeTo} onChange={(e) => setEdit({ ...edit, portRangeTo: Number(e.target.value) })} /></Field>
            <Field label="Status">
              <select className="input" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as NodeRow["status"] })}>
                <option value="ONLINE">Online</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="OFFLINE">Offline</option>
              </select>
            </Field>
            <div className="sm:col-span-3 flex justify-end"><button className="btn-primary" disabled={pending}><Save className="h-4 w-4" /> Save node</button></div>
          </form>
        )}
      </Modal>
    </>
  );
}

function Promos({ promos, currency }: { promos: Promo[]; currency: string }) {
  const { run, pending } = useAction();
  const [edit, setEdit] = useState<Promo | null>(null);
  return (
    <>
      <div className="flex justify-end"><button className="btn-primary" onClick={() => setEdit({ code: "", type: "PERCENT", value: 10, maxUses: null, expiresAt: null, active: true })}><Plus className="h-4 w-4" /> New promo code</button></div>
      <div className="card overflow-x-auto">
        <table className="data-table">
          <thead><tr><th>Code</th><th>Discount</th><th>Uses</th><th>Expires</th><th>Active</th><th /></tr></thead>
          <tbody>
            {promos.map((p) => {
              const expired = p.expiresAt && new Date(p.expiresAt) < new Date();
              return (
                <tr key={p.id} className={cn((!p.active || expired) && "opacity-50")}>
                  <td className="font-mono font-bold text-white">{p.code}</td>
                  <td>{p.type === "PERCENT" ? `${p.value}%` : formatMoney(p.value, currency)}</td>
                  <td>{p.uses}{p.maxUses ? ` / ${p.maxUses}` : ""}</td>
                  <td className="text-xs">{p.expiresAt ? `${shortDate(p.expiresAt)}${expired ? " (expired)" : ""}` : "never"}</td>
                  <td><OptimisticToggle checked={p.active} action={(v) => savePromo({ ...p, active: v })} /></td>
                  <td className="text-right">
                    <button className="btn-ghost btn-sm" onClick={() => setEdit(p)}>Edit</button>
                    <button className="btn-ghost btn-sm ml-1 hover:!text-red-300" onClick={() => confirm(`Delete ${p.code}?`) && run(() => deletePromo(p.id!))}><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              );
            })}
            {promos.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-zinc-500">No promo codes yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.code}` : "New promo code"}>
        {edit && (
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => savePromo({ id: edit.id, code: edit.code, type: edit.type, value: edit.value, maxUses: edit.maxUses, expiresAt: edit.expiresAt, active: edit.active }));
              if (r.ok) setEdit(null);
            }}
          >
            <Field label="Code"><input className="input font-mono uppercase" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} required /></Field>
            <Field label="Type">
              <select className="input" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as Promo["type"], value: e.target.value === "FIXED" ? 1000 : 10 })}>
                <option value="PERCENT">Percentage (%)</option>
                <option value="FIXED">Fixed amount ({currency})</option>
              </select>
            </Field>
            <Field label={edit.type === "PERCENT" ? "Percent off" : `Amount off (${currency})`}>
              <input className="input" type="number" min={edit.type === "PERCENT" ? 1 : 0.01} max={edit.type === "PERCENT" ? 100 : undefined} step={edit.type === "PERCENT" ? 1 : 0.01} value={edit.type === "PERCENT" ? edit.value : edit.value / 100} onChange={(e) => setEdit({ ...edit, value: edit.type === "PERCENT" ? Number(e.target.value) : Math.round(Number(e.target.value) * 100) })} required />
            </Field>
            <Field label="Max uses (blank = unlimited)"><input className="input" type="number" min={1} value={edit.maxUses ?? ""} onChange={(e) => setEdit({ ...edit, maxUses: e.target.value ? Number(e.target.value) : null })} /></Field>
            <Field label="Expiry date"><input className="input" type="date" value={edit.expiresAt?.slice(0, 10) ?? ""} onChange={(e) => setEdit({ ...edit, expiresAt: e.target.value ? new Date(`${e.target.value}T23:59:59+03:00`).toISOString() : null })} /></Field>
            <div className="flex items-end"><Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" /></div>
            <div className="sm:col-span-2"><button className="btn-primary w-full" disabled={pending}><Save className="h-4 w-4" /> Save promo</button></div>
          </form>
        )}
      </Modal>
    </>
  );
}

const HOOKS: { key: keyof Webhooks; label: string; hint: string }[] = [
  { key: "webhookSignups", label: "New signups", hint: "Every new account (email or OAuth)" },
  { key: "webhookTopups", label: "Top-up requests", hint: "Wallet top-up tickets with the requested amount" },
  { key: "webhookOrders", label: "Server orders", hint: "Every checkout, with resources & address" },
  { key: "webhookTickets", label: "Support tickets", hint: "New tickets and customer replies" },
  { key: "webhookBilling", label: "Billing alerts", hint: "Unpaid servers entering the grace period, deletions and world-backup hold requests (falls back to the tickets channel)" },
];

function WebhookForm({ initial }: { initial: Webhooks }) {
  const { run, pending } = useAction();
  const [w, setW] = useState(initial);
  return (
    <form className="card card-pad space-y-4" onSubmit={(e) => { e.preventDefault(); void run(() => saveWebhooks(w)); }}>
      <p className="text-sm text-zinc-400">Paste Discord channel webhook URLs (Channel settings → Integrations → Webhooks). Rich embeds are sent for each event.</p>
      {HOOKS.map((h) => (
        <Field key={h.key} label={h.label} hint={h.hint}>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" value={w[h.key]} onChange={(e) => setW({ ...w, [h.key]: e.target.value })} placeholder="https://discord.com/api/webhooks/…" />
            <button type="button" className="btn-ghost btn-sm" disabled={!w[h.key] || pending} onClick={() => run(() => testWebhook(w[h.key]), { refresh: false })}><Send className="h-3.5 w-3.5" /> Test</button>
          </div>
        </Field>
      ))}
      <button className="btn-primary" disabled={pending}><Save className="h-4 w-4" /> Save webhooks</button>
    </form>
  );
}

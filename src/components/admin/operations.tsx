"use client";

import { useConfirm } from "@/components/ui/confirm-dialog";
import type { Pill } from "@/lib/integration-health";
import { DemoModeCard, type DemoState } from "./demo-mode-card";
import { PurgeDemoCard } from "./purge-demo";
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Download, Megaphone, Plus, Save, Send, Settings2, Trash2, XCircle, Ticket, Pencil } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { Field, Modal, ProgressBar, Tabs, Toggle } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { broadcastNode, deleteNode, saveNode } from "@/actions/admin/ops";
import { DRIFT_LABEL } from "@/lib/dns-drift";
import type { DnsDriftReport } from "@/lib/dns";
import { repairAllDns, runDnsDriftScan } from "@/actions/admin/ops";
import { saveWebhooks, testWebhook } from "@/actions/admin/core";
import { cn } from "@/lib/utils";
import { PageHeader, SectionCard } from "./kit";
import { sellableLimit } from "@/lib/capacity-math";

type NodeRow = {
  id?: string; name: string; region: string; flag: string; publicIp: string; internalHost: string | null; provisioner: "MOCK" | "DOCKER" | "PTERODACTYL" | "CRAFTY" | "EXTERNAL";
  externalRef: string | null; maxSlots: number; maxRamGb: number; portRangeFrom: number; portRangeTo: number; status: "ONLINE" | "MAINTENANCE" | "OFFLINE";
  usedSlots?: number; usedRamGb?: number;
};
type Webhooks = { webhookSignups: string; webhookTopups: string; webhookOrders: string; webhookTickets: string; webhookBilling: string };

const FLAGS = ["🇶🇦", "🇸🇦", "🇦🇪", "🇰🇼", "🇧🇭", "🇴🇲", "🇩🇪", "🇫🇷", "🇬🇧", "🇺🇸", "🇸🇬", "🏠"];

function DnsDriftCard({ cloudflare }: { cloudflare: boolean }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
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
          <h2 className="text-base font-semibold text-text-primary">DNS drift detector</h2>
          <p className="text-xs text-text-secondary">Compares every server&apos;s subdomain in the database with the A + SRV records in Cloudflare.</p>
        </div>
        {!off && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost btn-sm" data-testid="dns-scan" disabled={pending} onClick={() => void scan()}>{report ? "Re-scan" : "Scan DNS now"}</button>
            <button
              className="btn-primary btn-sm"
              data-testid="dns-repair-all"
              disabled={pending || !report?.rows.length}
              onClick={async () => {
                const n = new Set(report!.rows.filter((r) => r.serverId).map((r) => r.serverId)).size;
                if (!(await confirm({ title: "Repair all DNS records?", body: `Re-sync DNS for ${n} server(s) and remove orphan records in Cloudflare.`, confirmLabel: "Repair all", danger: false }))) return;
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
        <p className="rounded-xl border border-status-pending/30 bg-status-pending/15 px-3 py-2 text-sm text-status-pending" data-testid="dns-off">DNS automation is off, set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID to enable it.</p>
      ) : report ? (
        report.rows.length ? (
          <div className="table-scroll table-scroll-sticky">
            <table className="data-table w-full text-sm">
              <thead><tr><th>Problem</th><th>Server</th><th>Host</th><th>Detail</th></tr></thead>
              <tbody>
                {report.rows.map((r, i) => (
                  <tr key={`${r.kind}-${r.recordId ?? r.serverId}-${i}`} data-testid="dns-drift-row">
                    <td><span className={cn("badge", r.kind === "orphan" ? "bg-text-secondary/15 text-text-secondary" : "bg-status-offline/15 text-status-offline")}>{DRIFT_LABEL[r.kind]}</span></td>
                    <td className="text-text-primary">{r.serverName ?? "-"}</td>
                    <td className="font-mono text-xs text-text-secondary">{r.host}</td>
                    <td className="text-xs text-text-secondary">{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-text-secondary">All {report.checked} server record(s) match Cloudflare.</p>
        )
      ) : (
        <p className="text-sm text-text-secondary">Not scanned yet.</p>
      )}
    </div>
  );
}

const PILL_STYLE: Record<Pill["status"], string> = {
  green: "bg-bg-elevated text-text-primary border border-border-subtle",
  amber: "bg-status-pending/15 text-status-pending",
  red: "bg-status-offline/15 text-status-offline",
};

function HealthPills({ pills }: { pills: (Pill & { key: string })[] }) {
  return (
    <div className="flex flex-wrap gap-2 text-xs" data-testid="health-pills">
      {pills.map((p) => (
        <span key={p.key} data-testid={`health-${p.key}`} data-status={p.status} title={p.tooltip} className={cn("badge cursor-help", PILL_STYLE[p.status])}>
          <span aria-hidden className={cn("inline-block h-1.5 w-1.5 rounded-full", p.status === "green" ? "bg-status-online" : p.status === "amber" ? "bg-status-pending" : "bg-status-offline")} />
          {p.label}
          <span className="sr-only">, {p.tooltip}</span>
        </span>
      ))}
    </div>
  );
}

export function Operations({ env, nodes, webhooks, health, demo }: { env: { mode: string; docker: boolean; pterodactyl: boolean; integrations: Record<string, boolean> }; nodes: NodeRow[]; webhooks: Webhooks; health: (Pill & { key: string })[]; demo: DemoState }) {
  const [tab, setTab] = useState<"nodes" | "webhooks">("nodes");
  const [exp, setExp] = useState({ from: "", to: "" });
  const txHref = `/api/admin/export/transactions.csv${exp.from || exp.to ? `?${new URLSearchParams({ ...(exp.from ? { from: exp.from } : {}), ...(exp.to ? { to: exp.to } : {}) })}` : ""}`;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Operations"
        actions={
          <>
            <Link href="/admin/settings" className="btn-ghost min-h-10" data-testid="to-settings"><Settings2 className="h-4 w-4" /> Promos &amp; growth</Link>
            <Link href="/admin/tickets" className="btn-ghost min-h-10"><Ticket className="h-4 w-4" /> Support desk</Link>
          </>
        }
      >
        Host nodes, integration health, exports and Discord notifications.
      </PageHeader>
      <SectionCard title="Integrations & runtime" testId="integrations">
        <div className="space-y-3">
          <HealthPills pills={health} />
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="badge border border-border-subtle bg-bg-elevated text-text-secondary">PROVISIONER_MODE = <span className="num">{env.mode}</span></span>
            <span className={cn("badge border border-border-subtle", env.docker ? "bg-bg-elevated text-text-primary" : "text-text-secondary")}>{env.docker ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />} Docker Engine {env.docker ? "reachable" : "not reachable"}</span>
            <span className={cn("badge border border-border-subtle", env.pterodactyl ? "bg-bg-elevated text-text-primary" : "text-text-secondary")}>{env.pterodactyl ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />} Pterodactyl {env.pterodactyl ? "configured" : "not configured"}</span>
          </div>
        </div>
      </SectionCard>
      <DemoModeCard state={demo} />
      <div className="card card-pad flex flex-wrap items-end gap-3" data-testid="csv-export">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-primary">Export CSV</h2>
          <p className="text-xs text-text-secondary">Excel-ready (UTF-8 with BOM). Admin only.</p>
        </div>
        <label className="text-xs text-text-secondary">From<input className="input mt-1" type="date" value={exp.from} onChange={(e) => setExp({ ...exp, from: e.target.value })} aria-label="Export from" /></label>
        <label className="text-xs text-text-secondary">To<input className="input mt-1" type="date" value={exp.to} onChange={(e) => setExp({ ...exp, to: e.target.value })} aria-label="Export to" /></label>
        <a className="btn-ghost" href={txHref} download data-testid="export-transactions"><Download className="h-4 w-4" /> Export CSV · transactions</a>
        <a className="btn-ghost" href="/api/admin/export/servers.csv" download data-testid="export-servers"><Download className="h-4 w-4" /> Export CSV · servers</a>
      </div>
      <Tabs tabs={[{ id: "nodes", label: "Nodes" }, { id: "webhooks", label: "Discord webhooks" }]} value={tab} onChange={setTab} />
      {tab === "nodes" && (
        <>
          <DnsDriftCard cloudflare={env.integrations["Cloudflare DNS"] === true} />
          <Nodes nodes={nodes} mode={env.mode} />
        </>
      )}
      {tab === "webhooks" && <WebhookForm initial={webhooks} />}
      <PurgeDemoCard />
    </div>
  );
}

/** New nodes default to the backend the container is configured for (never MOCK outside mock mode). */
function defaultBackend(mode: string): NodeRow["provisioner"] {
  const m = mode.toLowerCase();
  return m === "crafty" ? "CRAFTY" : m === "pterodactyl" || m === "pelican" ? "PTERODACTYL" : m === "mock" ? "MOCK" : "DOCKER";
}

function Nodes({ nodes, mode }: { nodes: NodeRow[]; mode: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [edit, setEdit] = useState<NodeRow | null>(null);
  const [cast, setCast] = useState<{ id: string; name: string; text: string; maintenance: boolean } | null>(null);
  return (
    <>
      <div className="flex justify-end">
        <button className="btn-primary" onClick={() => setEdit({ name: "", region: "Doha, Qatar", flag: "🇶🇦", publicIp: "", internalHost: null, provisioner: defaultBackend(mode), externalRef: null, maxSlots: 10, maxRamGb: 24, portRangeFrom: 25600, portRangeTo: 25699, status: "ONLINE" })}>
          <Plus className="h-4 w-4" /> Add node
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {nodes.map((n) => (
          <div key={n.id} className="card card-pad space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-base font-semibold text-text-primary">{n.flag} {n.name}</div>
                <div className="text-xs text-text-secondary">{n.region} · {n.provisioner} · <span className="num">{n.publicIp}</span></div>
              </div>
              <StatusBadge status={n.status} />
            </div>
            <div className="num text-xs text-text-secondary">Slots {n.usedSlots}/{sellableLimit(n.maxSlots)}</div>
            <ProgressBar value={n.usedSlots ?? 0} max={sellableLimit(n.maxSlots) || 1} />
            <div className="text-xs text-text-secondary">RAM {n.usedRamGb}/{n.maxRamGb} GB</div>
            <ProgressBar value={n.usedRamGb ?? 0} max={n.maxRamGb || 1} tone="accent" />
            <div className="text-xs text-text-secondary">Ports {n.portRangeFrom}–{n.portRangeTo}</div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost btn-sm" onClick={() => setEdit(n)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
              <button className="btn-ghost btn-sm" onClick={async () => {
                if (n.status === "ONLINE" && !(await confirm({ title: `Put ${n.name} in maintenance?`, body: "New orders skip this node and the status page shows maintenance. If it is the only online node, the whole storefront switches to Out of Stock until you set it online again. Running servers are not stopped.", confirmLabel: "Set maintenance", danger: false }))) return;
                void run(() => saveNode({ ...n, status: n.status === "ONLINE" ? "MAINTENANCE" : "ONLINE" }));
              }}>{n.status === "ONLINE" ? "Set maintenance" : "Set online"}</button>
              <button className="btn-ghost btn-sm" onClick={() => setCast({ id: n.id!, name: n.name, text: "Node rebooting in 5 minutes for maintenance, please find a safe spot and log off. Back shortly!", maintenance: n.status === "ONLINE" })}><Megaphone className="h-3.5 w-3.5" /> Broadcast</button>
              <button className="btn-ghost btn-sm hover:!text-status-offline" onClick={async () => { if (await confirm({ title: `Delete node ${n.name}?`, body: "The node record is removed. Servers must be moved off it first.", confirmLabel: "Delete node", typed: n.name })) void run(() => deleteNode(n.id!)); }} aria-label={`Delete node ${n.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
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
            <p className="text-sm text-text-secondary">Sent as <code>/say [Maintenance] …</code> to every running server on this node.</p>
            <div className="flex flex-wrap gap-1.5">
              {["Node rebooting in 5 minutes for maintenance, please find a safe spot and log off. Back shortly!", "Node rebooting in 1 minute, log off now to avoid losing progress.", "Maintenance finished, thanks for your patience!"].map((t) => (
                <button type="button" key={t} className="rounded-full border border-border-subtle px-2 py-0.5 text-xs text-text-secondary hover:border-border-strong" onClick={() => setCast({ ...cast, text: t })}>{t.slice(0, 32)}…</button>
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
                <option value="CRAFTY">Crafty Controller</option>
                <option value="DOCKER">Docker (local itzg containers)</option>
                <option value="PTERODACTYL">Pterodactyl / Pelican</option>
                {(mode.toLowerCase() === "mock" || edit.provisioner === "MOCK") && <option value="MOCK">Mock (simulation only)</option>}
                <option value="EXTERNAL">External (listing only)</option>
              </select>
            </Field>
            <Field label="Max server slots" hint={`Effective: ${sellableLimit(edit.maxSlots)} slot(s). 1–9 are respected exactly, 0 pauses sales, a blank or invalid value falls back to 10.`}><input className="input" type="number" min={0} value={edit.maxSlots} onChange={(e) => setEdit({ ...edit, maxSlots: Number(e.target.value) })} /></Field>
            <Field label="Max RAM (GB)" hint={`Effective: ${edit.maxRamGb} GB sellable on this node.`}><input className="input" type="number" min={0} value={edit.maxRamGb} onChange={(e) => setEdit({ ...edit, maxRamGb: Number(e.target.value) })} /></Field>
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

const HOOKS: { key: keyof Webhooks; label: string; hint: string }[] = [
  { key: "webhookSignups", label: "New signups", hint: "Every new account (email or OAuth)" },
  { key: "webhookTopups", label: "Top-up requests", hint: "Website-ticket and Discord-ticket top-up requests from customers" },
  { key: "webhookOrders", label: "Server orders", hint: "Every checkout, with resources & address" },
  { key: "webhookTickets", label: "Support tickets", hint: "New tickets and customer replies" },
  { key: "webhookBilling", label: "Billing alerts", hint: "Unpaid servers entering the grace period, deletions and world-backup hold requests (falls back to the tickets channel)" },
];

function WebhookForm({ initial }: { initial: Webhooks }) {
  const { run, pending } = useAction();
  const [w, setW] = useState(initial);
  return (
    <form className="card card-pad space-y-4" onSubmit={(e) => { e.preventDefault(); void run(() => saveWebhooks(w)); }}>
      <p className="text-sm text-text-secondary">Paste Discord channel webhook URLs (Channel settings → Integrations → Webhooks). Rich embeds are sent for each event.</p>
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

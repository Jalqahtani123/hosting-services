"use client";

import { useState } from "react";
import { BellRing, Lock, Mail, MemoryStick, Minus, Plus, Save, Trash2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { ProgressBar } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { TimeAgo } from "@/components/time-ago";
import { updateBillingRules } from "@/actions/admin/core";
import { notifyWaitlistNow, removeWaitlistEntry } from "@/actions/lifecycle";
import { notifyNextWaitlistPlayer } from "@/actions/admin/waitlist";
import { formatMoney, toMajor } from "@/lib/money";
import { cn } from "@/lib/utils";

export type BillingRules = { maxRamGb: number; usedRamGb: number; maxCustomerSpots: number; maxOrderAmount: number | null; maxWalletCap: number | null; gracePeriodDays: number; inGrace: number };
export type CapacityNode = { id: string; name: string; flag: string; region: string; provisioner: string; status: "ONLINE" | "MAINTENANCE" | "OFFLINE"; usedSlots: number; maxSlots: number; usedRamGb: number; maxRamGb: number };
export type WaitlistRow = { id: string; email: string; name: string | null; discord: string | null; notifiedAt: string | null; createdAt: string };

const money = (v: number | null) => (v === null ? "" : String(toMajor(v)));
const parse = (v: string) => (v.trim() === "" ? null : Number(v));

/** ONE capacity card (hosting spots, RAM pool, per-node usage, spend caps, grace days) plus the waitlist. */
export function BillingRulesCard({
  isAdmin,
  currency,
  spots,
  rules,
  nodes,
  waitlist,
}: {
  isAdmin: boolean;
  currency: string;
  spots: { max: number; used: number; remaining: number };
  rules: BillingRules;
  nodes: CapacityNode[];
  waitlist: WaitlistRow[];
}) {
  const { run, pending } = useAction();
  const [notifyMode, setNotifyMode] = useState<"next" | "all">("next");
  const [maxSpots, setMaxSpots] = useState(rules.maxCustomerSpots);
  const [maxOrder, setMaxOrder] = useState(money(rules.maxOrderAmount));
  const [walletCap, setWalletCap] = useState(money(rules.maxWalletCap));
  const [grace, setGrace] = useState(rules.gracePeriodDays);
  const [maxRam, setMaxRam] = useState(rules.maxRamGb);
  const dirty =
    maxSpots !== rules.maxCustomerSpots || maxRam !== rules.maxRamGb || maxOrder !== money(rules.maxOrderAmount) || walletCap !== money(rules.maxWalletCap) || grace !== rules.gracePeriodDays;
  const previewRemaining = Math.max(0, maxSpots - spots.used);
  const freeRam = Math.max(0, maxRam - rules.usedRamGb);
  const waiting = waitlist.filter((w) => !w.notifiedAt);

  return (
    <section className="grid min-w-0 gap-4 xl:grid-cols-[1.6fr_1fr]" data-testid="capacity-card">
      <div className={cn("card card-pad min-w-0", previewRemaining === 0 ? "border-status-offline/30" : "border-border-subtle")}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary"><Lock className="h-4 w-4 text-text-primary" /> Capacity &amp; billing rules</h2>
            <p className="text-xs text-text-secondary">
              Hosting spots and the RAM pool are the strict limits for customer servers (staff-only servers never use a spot). When either runs out the storefront
              shows “Currently Full” and collects a waitlist.
            </p>
          </div>
          {isAdmin && (
            <button
              className="btn-primary"
              disabled={!dirty || pending}
              onClick={() =>
                run(() => updateBillingRules({ maxCustomerSpots: maxSpots, maxRamGb: maxRam, maxOrderAmount: parse(maxOrder), maxWalletCap: parse(walletCap), gracePeriodDays: grace }))
              }
            >
              <Save className="h-4 w-4" /> Save
            </button>
          )}
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <span className="label">Max active customer spots (0–100)</span>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost btn-sm" disabled={!isAdmin} onClick={() => setMaxSpots((v) => Math.max(0, v - 1))} aria-label="Fewer spots"><Minus className="h-3.5 w-3.5" /></button>
              <input
                className="input w-20 text-center font-mono text-lg font-semibold"
                type="number"
                min={0}
                max={100}
                value={maxSpots}
                disabled={!isAdmin}
                onChange={(e) => setMaxSpots(Math.max(0, Math.min(100, Math.floor(Number(e.target.value) || 0))))}
                aria-label="Max customer spots"
              />
              <button type="button" className="btn-ghost btn-sm" disabled={!isAdmin} onClick={() => setMaxSpots((v) => Math.min(100, v + 1))} aria-label="More spots"><Plus className="h-3.5 w-3.5" /></button>
            </div>
            <div className="mt-3 mb-1 flex justify-between text-sm">
              <span className="text-text-secondary">{spots.used} occupied</span>
              <span className={cn("font-semibold", previewRemaining ? "text-text-primary" : "text-status-offline")}>
                {previewRemaining ? `${previewRemaining} open` : (maxSpots > 0 ? `Currently full (${spots.used}/${maxSpots})` : "Currently full")}
              </span>
            </div>
            <ProgressBar value={spots.used} max={maxSpots || 1} />
            {maxSpots < spots.used && <p className="mt-2 text-xs text-status-pending">Below the {spots.used} servers already running, nobody is removed, but no new orders are taken until enough are released.</p>}
          </div>
          <div>
            <span className="label flex items-center gap-1.5"><MemoryStick className="h-3.5 w-3.5" /> Max RAM pool (GB)</span>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost btn-sm" disabled={!isAdmin} onClick={() => setMaxRam((v) => Math.max(0, v - 1))} aria-label="Less RAM"><Minus className="h-3.5 w-3.5" /></button>
              <input
                className="input w-24 text-center font-mono text-lg font-semibold"
                type="number"
                min={0}
                max={100000}
                value={maxRam}
                disabled={!isAdmin}
                onChange={(e) => setMaxRam(Math.max(0, Math.min(100000, Math.floor(Number(e.target.value) || 0))))}
                aria-label="Max RAM pool"
                data-testid="capacity-max-ram"
              />
              <button type="button" className="btn-ghost btn-sm" disabled={!isAdmin} onClick={() => setMaxRam((v) => Math.min(100000, v + 1))} aria-label="More RAM"><Plus className="h-3.5 w-3.5" /></button>
              <span className="text-sm text-text-secondary">GB</span>
            </div>
            <div className="mt-3 mb-1 flex justify-between text-sm">
              <span className="text-text-secondary">{rules.usedRamGb} GB allocated</span>
              <span className={cn("font-semibold", freeRam ? "text-text-primary" : "text-status-offline")}>{freeRam} GB free</span>
            </div>
            <ProgressBar value={rules.usedRamGb} max={maxRam || 1} tone="accent" />
            <p className="mt-2 text-xs text-text-secondary" data-testid="capacity-effective">
              Effective now: <span className="num text-text-secondary">{maxRam} GB</span> pool, <span className="num text-text-secondary">{maxSpots}</span> customer spot(s)
              {nodes.length > 0 && <>, node limits <span className="num text-text-secondary">{nodes.reduce((a, n) => a + n.maxSlots, 0)}</span> slot(s) / <span className="num text-text-secondary">{nodes.reduce((a, n) => a + n.maxRamGb, 0)} GB</span> (the lower limit wins)</>}.
            </p>
          </div>
          <div className="space-y-3 md:col-span-2 md:grid md:grid-cols-3 md:gap-4 md:space-y-0">
            <label className="block">
              <span className="label">Max order amount ({currency}), blank = unlimited</span>
              <input className="input font-mono" type="number" min={0} step="0.5" value={maxOrder} disabled={!isAdmin} onChange={(e) => setMaxOrder(e.target.value)} placeholder="unlimited" />
            </label>
            <label className="block">
              <span className="label">Max wallet balance ({currency}), blank = unlimited</span>
              <input className="input font-mono" type="number" min={0} step="0.5" value={walletCap} disabled={!isAdmin} onChange={(e) => setWalletCap(e.target.value)} placeholder="unlimited" />
            </label>
            <label className="block">
              <span className="label">Unpaid grace period (days)</span>
              <input className="input w-24 font-mono" type="number" min={1} max={30} value={grace} disabled={!isAdmin} onChange={(e) => setGrace(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
              <span className="mt-1 block text-xs text-text-secondary">
                Unrenewed servers are paused for this many days, then deleted and their spot released. {rules.inGrace} server(s) in grace right now.
              </span>
            </label>
          </div>
        </div>
        <div className="table-scroll table-scroll-sticky mt-6" data-testid="capacity-nodes">
          <table className="data-table min-w-[26rem]">
            <thead><tr><th className="sticky-col">Node</th><th>Status</th><th>Slots</th><th>RAM (GB)</th></tr></thead>
            <tbody>
              {nodes.map((n) => (
                <tr key={n.id}>
                  <td className="sticky-col"><span className="me-1">{n.flag}</span><span className="font-medium text-text-primary">{n.name}</span><div className="text-xs text-text-secondary">{n.region} · {n.provisioner}</div></td>
                  <td><StatusBadge status={n.status} /></td>
                  <td className="font-mono text-sm tabular-nums">{n.usedSlots} / {n.maxSlots}<div className="mt-1 w-28"><ProgressBar value={n.usedSlots} max={n.maxSlots || 1} /></div></td>
                  <td className="font-mono text-sm tabular-nums">{n.usedRamGb} / {n.maxRamGb}<div className="mt-1 w-28"><ProgressBar value={n.usedRamGb} max={n.maxRamGb || 1} tone="accent" /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {isAdmin && <p className="mt-2 text-xs text-text-secondary">Per-node limits and ports are edited in Operations → Nodes.</p>}
        </div>
        <p className="mt-4 text-xs text-text-secondary">
          Per-customer overrides live in Users &amp; wallets. Current global caps: orders {rules.maxOrderAmount === null ? "unlimited" : formatMoney(rules.maxOrderAmount, currency)} ·
          wallets {rules.maxWalletCap === null ? "unlimited" : formatMoney(rules.maxWalletCap, currency)}.
        </p>
      </div>

      <div className="card card-pad">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary"><BellRing className="h-4 w-4 text-accent-primary" /> Waitlist</h2>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="sr-only" htmlFor="waitlist-notify-mode">Who to notify</label>
              <select id="waitlist-notify-mode" className="input h-8 py-0 text-xs" data-testid="waitlist-notify-mode" value={notifyMode} onChange={(e) => setNotifyMode(e.target.value as "next" | "all")}>
                <option value="next">Oldest waiting player</option>
                <option value="all">Everyone waiting</option>
              </select>
              <button
                className="btn-ghost btn-sm"
                data-testid="waitlist-notify"
                disabled={pending || !waiting.length}
                onClick={() => run(() => (notifyMode === "next" ? notifyNextWaitlistPlayer() : notifyWaitlistNow()))}
                title={notifyMode === "next" ? "Email only the oldest player who has not been notified yet" : "Email everyone still waiting that a spot is open"}
              >
                <Mail className="h-3.5 w-3.5" /> Notify waitlist
              </button>
            </div>
          )}
        </div>
        <p className="mb-3 text-xs text-text-secondary">{waiting.length} waiting · emailed automatically as soon as a spot frees up.</p>
        <ul className="max-h-72 divide-y divide-border-subtle overflow-y-auto text-sm scrollbar-thin">
          {waitlist.map((w, i) => (
            <li key={w.id} className="flex items-center gap-3 py-2">
              <span className="w-6 text-right font-mono text-xs text-text-secondary">#{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-text-primary">{w.name ? `${w.name} · ` : ""}{w.email}</span>
                <span className="text-xs text-text-secondary">
                  joined <TimeAgo date={w.createdAt} />
                  {w.notifiedAt && <> · <span className="text-text-primary">emailed <TimeAgo date={w.notifiedAt} /></span></>}
                </span>
              </span>
              {isAdmin && (
                <button className="rounded p-1 text-text-secondary hover:text-status-offline" onClick={() => run(() => removeWaitlistEntry(w.id))} aria-label={`Remove ${w.email}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
          {!waitlist.length && <li className="py-6 text-center text-text-secondary">Nobody is waiting.</li>}
        </ul>
      </div>
    </section>
  );
}

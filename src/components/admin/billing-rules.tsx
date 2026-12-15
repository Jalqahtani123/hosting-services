"use client";

import { useState } from "react";
import { BellRing, Lock, Mail, Minus, Plus, Save, Trash2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { ProgressBar } from "@/components/ui/primitives";
import { TimeAgo } from "@/components/time-ago";
import { updateBillingRules } from "@/actions/admin/core";
import { notifyWaitlistNow, removeWaitlistEntry } from "@/actions/lifecycle";
import { notifyNextWaitlistPlayer } from "@/actions/admin/waitlist";
import { formatMoney, toMajor } from "@/lib/money";
import { cn } from "@/lib/utils";

export type BillingRules = { maxCustomerSpots: number; maxOrderAmount: number | null; maxWalletCap: number | null; gracePeriodDays: number; inGrace: number };
export type WaitlistRow = { id: string; email: string; name: string | null; discord: string | null; notifiedAt: string | null; createdAt: string };

const money = (v: number | null) => (v === null ? "" : String(toMajor(v)));
const parse = (v: string) => (v.trim() === "" ? null : Number(v));

/** Strict hosting-spot lock, spend caps, the unpaid grace period and the waitlist. */
export function BillingRulesCard({
  isAdmin,
  currency,
  spots,
  rules,
  waitlist,
}: {
  isAdmin: boolean;
  currency: string;
  spots: { max: number; used: number; remaining: number };
  rules: BillingRules;
  waitlist: WaitlistRow[];
}) {
  const { run, pending } = useAction();
  const [maxSpots, setMaxSpots] = useState(rules.maxCustomerSpots);
  const [maxOrder, setMaxOrder] = useState(money(rules.maxOrderAmount));
  const [walletCap, setWalletCap] = useState(money(rules.maxWalletCap));
  const [grace, setGrace] = useState(rules.gracePeriodDays);
  const dirty =
    maxSpots !== rules.maxCustomerSpots || maxOrder !== money(rules.maxOrderAmount) || walletCap !== money(rules.maxWalletCap) || grace !== rules.gracePeriodDays;
  const previewRemaining = Math.max(0, maxSpots - spots.used);
  const waiting = waitlist.filter((w) => !w.notifiedAt);

  return (
    <section className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
      <div className={cn("card card-pad", previewRemaining === 0 ? "border-red-500/40" : "border-brand/30")}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-white"><Lock className="h-4 w-4 text-brand" /> Hosting spots & billing rules</h2>
            <p className="text-xs text-zinc-400">
              Spots are a strict limit on customer servers (staff-only servers never use one). When every spot is taken the storefront shows “Currently Full” and
              collects a waitlist.
            </p>
          </div>
          {isAdmin && (
            <button
              className="btn-primary"
              disabled={!dirty || pending}
              onClick={() =>
                run(() => updateBillingRules({ maxCustomerSpots: maxSpots, maxOrderAmount: parse(maxOrder), maxWalletCap: parse(walletCap), gracePeriodDays: grace }))
              }
            >
              <Save className="h-4 w-4" /> Save rules
            </button>
          )}
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <span className="label">Max active customer spots (0–100)</span>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost btn-sm" disabled={!isAdmin} onClick={() => setMaxSpots((v) => Math.max(0, v - 1))} aria-label="Fewer spots"><Minus className="h-3.5 w-3.5" /></button>
              <input
                className="input w-20 text-center font-mono text-lg font-bold"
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
              <span className="text-zinc-300">{spots.used} occupied</span>
              <span className={cn("font-semibold", previewRemaining ? "text-brand" : "text-red-400")}>
                {previewRemaining ? `${previewRemaining} open` : `Currently full (${spots.used}/${maxSpots})`}
              </span>
            </div>
            <ProgressBar value={spots.used} max={maxSpots || 1} />
            {maxSpots < spots.used && <p className="mt-2 text-xs text-amber-300">Below the {spots.used} servers already running — nobody is removed, but no new orders are taken until enough are released.</p>}
          </div>
          <div className="space-y-3">
            <label className="block">
              <span className="label">Max order amount ({currency}) — blank = unlimited</span>
              <input className="input font-mono" type="number" min={0} step="0.5" value={maxOrder} disabled={!isAdmin} onChange={(e) => setMaxOrder(e.target.value)} placeholder="unlimited" />
            </label>
            <label className="block">
              <span className="label">Max wallet balance ({currency}) — blank = unlimited</span>
              <input className="input font-mono" type="number" min={0} step="0.5" value={walletCap} disabled={!isAdmin} onChange={(e) => setWalletCap(e.target.value)} placeholder="unlimited" />
            </label>
            <label className="block">
              <span className="label">Unpaid grace period (days)</span>
              <input className="input w-24 font-mono" type="number" min={1} max={30} value={grace} disabled={!isAdmin} onChange={(e) => setGrace(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
              <span className="mt-1 block text-xs text-zinc-500">
                Unrenewed servers are paused for this many days, then deleted and their spot released. {rules.inGrace} server(s) in grace right now.
              </span>
            </label>
          </div>
        </div>
        <p className="mt-4 text-xs text-zinc-500">
          Per-customer overrides live in Users &amp; wallets. Current global caps: orders {rules.maxOrderAmount === null ? "unlimited" : formatMoney(rules.maxOrderAmount, currency)} ·
          wallets {rules.maxWalletCap === null ? "unlimited" : formatMoney(rules.maxWalletCap, currency)}.
        </p>
      </div>

      <div className="card card-pad">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white"><BellRing className="h-4 w-4 text-accent" /> Waitlist</h2>
          {isAdmin && (
            <div className="flex flex-wrap gap-1.5">
              <button className="btn-ghost btn-sm" data-testid="waitlist-notify-next" disabled={pending || !waiting.length} onClick={() => run(() => notifyNextWaitlistPlayer())} title="Email only the oldest player who has not been notified yet">
                <Mail className="h-3.5 w-3.5" /> Notify next player
              </button>
              <button className="btn-ghost btn-sm" data-testid="waitlist-notify-all" disabled={pending || !waiting.length} onClick={() => run(() => notifyWaitlistNow())} title="Email everyone still waiting that a spot is open">
                <Mail className="h-3.5 w-3.5" /> Notify now
              </button>
            </div>
          )}
        </div>
        <p className="mb-3 text-xs text-zinc-400">{waiting.length} waiting · emailed automatically as soon as a spot frees up.</p>
        <ul className="max-h-72 divide-y divide-white/5 overflow-y-auto text-sm scrollbar-thin">
          {waitlist.map((w, i) => (
            <li key={w.id} className="flex items-center gap-3 py-2">
              <span className="w-6 text-right font-mono text-xs text-zinc-500">#{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-zinc-200">{w.name ? `${w.name} · ` : ""}{w.email}</span>
                <span className="text-xs text-zinc-500">
                  joined <TimeAgo date={w.createdAt} />
                  {w.notifiedAt && <> · <span className="text-emerald-400">emailed <TimeAgo date={w.notifiedAt} /></span></>}
                </span>
              </span>
              {isAdmin && (
                <button className="rounded p-1 text-zinc-500 hover:text-red-400" onClick={() => run(() => removeWaitlistEntry(w.id))} aria-label={`Remove ${w.email}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
          {!waitlist.length && <li className="py-6 text-center text-zinc-500">Nobody is waiting.</li>}
        </ul>
      </div>
    </section>
  );
}

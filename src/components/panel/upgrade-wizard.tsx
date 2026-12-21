"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, Loader2 } from "lucide-react";
import { Slider } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { previewUpgrade, upgradeServer } from "@/actions/advanced";
import { formatMoney } from "@/lib/money";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { HelpTip } from "@/components/ui/help-tip";
import { upgradeBreakdown } from "@/lib/upgrade-quote";

type Preview = { charge: number; refund: number; newMonthly: number; monthlyDelta: number; daysLeft: number; reason: string | null; minRam: number; maxRam: number; cpuCores: number; wallet: number };

/** Change RAM / CPU mid-month: pay or get back only the difference for the days left. */
export function UpgradeWizard({ serverId, ramGb, cpuCores, currency }: { serverId: string; ramGb: number; cpuCores: number; currency: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [ram, setRam] = useState(ramGb);
  const [p, setP] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await previewUpgrade(serverId, ram);
      setLoading(false);
      if (r.ok && r.data) setP(r.data as Preview);
    }, 250);
    return () => clearTimeout(t);
  }, [serverId, ram]);
  const cpu = p?.cpuCores ?? cpuCores;
  const changed = ram !== ramGb;
  return (
    <div className="card card-pad space-y-4" data-testid="upgrade-wizard">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-white"><ArrowUpCircle className="h-5 w-5 text-ice" /> Upgrade or downgrade <HelpTip label="What are prorated upgrades?">Prorated means you only pay for what you use. If you upgrade halfway through the month you pay half of the price difference; if you downgrade you get half of it back as wallet credit. Your renewal date does not change.</HelpTip></h3>
      <p className="text-sm text-zinc-400">Change resources any time. You only pay (or get back) the difference for the days left in this billing month.</p>
      <div className="space-y-2">
        <Slider label="RAM" suffix=" GB" min={Math.min(ramGb, p?.minRam ?? 1)} max={Math.max(ramGb, p?.maxRam ?? ramGb)} value={ram} onChange={setRam} />
        <p className="text-xs text-zinc-400" data-testid="upgrade-auto-cpu">Automatically included: <span className="font-semibold text-zinc-200">{cpu} vCPU</span>, scales with your RAM.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">Days left</div><div className="font-semibold tabular-nums text-white">{p?.daysLeft ?? "-"}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">{p && p.refund > 0 ? "Credit back now" : "Pay now"}</div><div className="font-semibold tabular-nums text-white">{p ? formatMoney(p.refund > 0 ? p.refund : p.charge, currency) : "-"}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">New monthly price</div><div className="font-semibold tabular-nums text-white">{p ? formatMoney(p.newMonthly, currency) : "-"}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">Your wallet</div><div className="font-semibold tabular-nums text-white">{p ? formatMoney(p.wallet, currency) : "-"}</div></div>
      </div>
      {p && changed && !p.reason && <Breakdown p={p} currency={currency} />}
      {p?.reason && changed && <p className="rounded-xl bg-ember/10 px-3 py-2 text-sm text-amber-300">{p.reason}</p>}
      <button
        className="btn-primary"
        disabled={!changed || pending || loading || !!p?.reason}
        onClick={async () => (await confirm({ title: `Change to ${ram} GB RAM / ${cpu} vCPU?`, body: p ? (p.refund > 0 ? `${formatMoney(p.refund, currency)} is credited back to your wallet.` : `${formatMoney(p.charge, currency)} is charged from your wallet now.`) : undefined, confirmLabel: "Apply change", danger: false })) && run(() => upgradeServer(serverId, ram))}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Apply change
      </button>
    </div>
  );
}

function Breakdown({ p, currency }: { p: Preview; currency: string }) {
  const b = upgradeBreakdown(p);
  return (
    <div data-testid="upgrade-breakdown" className="space-y-3 rounded-xl border border-line bg-black/20 shadow-[inset_0_1px_0_var(--glass-highlight)] p-4 text-sm">
      <div>
        <div className="mb-1 flex justify-between text-xs text-zinc-400"><span>Days remaining in this cycle</span><span className="tabular-nums">{b.daysLeft} / 30</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-ice transition-all" style={{ width: `${b.remainingPct}%` }} /></div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-zinc-400">Old daily rate</div><div className="font-semibold tabular-nums text-white">{formatMoney(b.oldDaily, currency)}</div></div>
        <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-zinc-400">New daily rate</div><div className="font-semibold tabular-nums text-white">{formatMoney(b.newDaily, currency)}</div></div>
        <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-zinc-400">Per day</div><div className={`font-semibold tabular-nums ${b.dailyDelta > 0 ? "text-amber-300" : "text-ice"}`}>{b.dailyDelta > 0 ? "+" : ""}{formatMoney(b.dailyDelta, currency)}</div></div>
      </div>
      <ul className="divide-y divide-white/5">
        {b.lines.map((l, i) => (
          <li key={i} className={`flex justify-between py-1.5 ${i === 2 ? "font-semibold text-white" : "text-zinc-300"}`}><span>{l.label}</span><span className="tabular-nums">{i === 2 && l.amount < 0 ? "−" : ""}{formatMoney(Math.abs(l.amount), currency)}</span></li>
        ))}
      </ul>
    </div>
  );
}

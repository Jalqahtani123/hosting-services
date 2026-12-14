"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, Loader2 } from "lucide-react";
import { Slider } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { previewUpgrade, upgradeServer } from "@/actions/advanced";
import { formatMoney } from "@/lib/money";

type Preview = { charge: number; refund: number; newMonthly: number; monthlyDelta: number; daysLeft: number; reason: string | null; maxRam: number; maxCpu: number; wallet: number };

/** Change RAM / CPU mid-month: pay or get back only the difference for the days left. */
export function UpgradeWizard({ serverId, ramGb, cpuCores, currency }: { serverId: string; ramGb: number; cpuCores: number; currency: string }) {
  const { run, pending } = useAction();
  const [ram, setRam] = useState(ramGb);
  const [cpu, setCpu] = useState(cpuCores);
  const [p, setP] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await previewUpgrade(serverId, ram, cpu);
      setLoading(false);
      if (r.ok && r.data) setP(r.data as Preview);
    }, 250);
    return () => clearTimeout(t);
  }, [serverId, ram, cpu]);
  const changed = ram !== ramGb || cpu !== cpuCores;
  return (
    <div className="card card-pad space-y-4" data-testid="upgrade-wizard">
      <h3 className="flex items-center gap-2 text-lg font-bold text-white"><ArrowUpCircle className="h-5 w-5 text-brand" /> Upgrade or downgrade</h3>
      <p className="text-sm text-zinc-400">Change resources any time. You only pay (or get back) the difference for the days left in this billing month.</p>
      <div className="grid gap-5 sm:grid-cols-2">
        <Slider label="RAM" suffix=" GB" min={1} max={Math.max(ramGb, p?.maxRam ?? ramGb)} value={ram} onChange={setRam} />
        <Slider label="vCPU" min={1} max={Math.max(cpuCores, p?.maxCpu ?? cpuCores)} value={cpu} onChange={setCpu} />
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">Days left</div><div className="font-bold tabular-nums text-white">{p?.daysLeft ?? "—"}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">{p && p.refund > 0 ? "Credit back now" : "Pay now"}</div><div className="font-bold tabular-nums text-white">{p ? formatMoney(p.refund > 0 ? p.refund : p.charge, currency) : "—"}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">New monthly price</div><div className="font-bold tabular-nums text-white">{p ? formatMoney(p.newMonthly, currency) : "—"}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">Your wallet</div><div className="font-bold tabular-nums text-white">{p ? formatMoney(p.wallet, currency) : "—"}</div></div>
      </div>
      {p?.reason && changed && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-300">{p.reason}</p>}
      <button
        className="btn-primary"
        disabled={!changed || pending || loading || !!p?.reason}
        onClick={() => confirm(`Change to ${ram} GB RAM / ${cpu} vCPU?`) && run(() => upgradeServer(serverId, ram, cpu))}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Apply change
      </button>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";

export function ReferralCard({ code, invited, rewarded, earned, reward, friendBonus, currency }: { code: string; invited: number; rewarded: number; earned: number; reward: number; friendBonus: number; currency: string }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/?ref=${code}`;
  return (
    <div className="card card-pad space-y-3" data-testid="referral-card">
      <h2 className="flex items-center gap-2 font-bold text-white"><Gift className="h-5 w-5 text-brand" /> Refer friends, earn credit</h2>
      <p className="text-sm text-zinc-400">
        Share your link. When a friend signs up and places their first paid order, you get <b className="text-white">{formatMoney(reward, currency)}</b>
        {friendBonus > 0 && <> and they get <b className="text-white">{formatMoney(friendBonus, currency)}</b></>} in wallet credit.
      </p>
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-950/60 px-3 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-sm text-white" data-testid="referral-link">{origin ? link : `/?ref=${code}`}</code>
        <CopyButton value={link} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-xl bg-white/5 p-2"><div className="text-lg font-bold tabular-nums text-white">{invited}</div><div className="text-xs text-zinc-400">Signed up</div></div>
        <div className="rounded-xl bg-white/5 p-2"><div className="text-lg font-bold tabular-nums text-white">{rewarded}</div><div className="text-xs text-zinc-400">Ordered</div></div>
        <div className="rounded-xl bg-white/5 p-2"><div className="text-lg font-bold tabular-nums text-emerald-300">{formatMoney(earned, currency)}</div><div className="text-xs text-zinc-400">Earned</div></div>
      </div>
    </div>
  );
}

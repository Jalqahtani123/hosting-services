"use client";

import { useState } from "react";
import { Gift } from "lucide-react";
import { CopyButton, Slider } from "@/components/ui/primitives";
import { referralEarnings } from "@/lib/referral-calc";
import { formatMoney } from "@/lib/money";

export function ReferralCard({ code, invited, rewarded, earned, reward, friendBonus, currency, origin }: { origin: string; code: string; invited: number; rewarded: number; earned: number; reward: number; friendBonus: number; currency: string }) {
  const [friends, setFriends] = useState(5);
  const link = `${origin}/?ref=${code}`;
  return (
    <div className="card card-pad space-y-3" data-testid="referral-card">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Gift className="h-4 w-4 text-zinc-500" /> Refer friends, earn credit</h2>
      <p className="text-sm text-zinc-400">
        Share your link. When a friend signs up and places their first paid order, you get <b className="text-white">{formatMoney(reward, currency)}</b>
        {friendBonus > 0 && <> and they get <b className="text-white">{formatMoney(friendBonus, currency)}</b></>} in wallet credit.
      </p>
      <div className="flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
        <code className="min-w-0 flex-1 num truncate text-sm text-white" data-testid="referral-link">{link}</code>
        <CopyButton value={link} />
      </div>
      <div className="card-2 p-3" data-testid="referral-calculator">
        <Slider label="Friends who order" min={1} max={20} value={friends} onChange={setFriends} />
        <p className="mt-2 text-sm text-zinc-300">
          If <b className="num text-white">{friends}</b> {friends === 1 ? "friend orders" : "friends order"}: you earn <b className="num text-zinc-100" data-testid="referral-calc-total">{formatMoney(referralEarnings(friends, reward), currency)}</b>
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="card-2 p-2"><div className="num text-lg font-semibold text-white">{invited}</div><div className="text-xs text-zinc-400">Signed up</div></div>
        <div className="card-2 p-2"><div className="num text-lg font-semibold text-white">{rewarded}</div><div className="text-xs text-zinc-400">Ordered</div></div>
        <div className="card-2 p-2"><div className="num text-lg font-semibold text-zinc-100">{formatMoney(earned, currency)}</div><div className="text-xs text-zinc-400">Earned</div></div>
      </div>
    </div>
  );
}

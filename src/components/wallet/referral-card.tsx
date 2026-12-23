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
      <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary"><Gift className="h-4 w-4 text-text-muted" /> Refer friends, earn credit</h2>
      <p className="text-sm text-text-secondary">
        Share your link. When a friend signs up and places their first paid order, you get <b className="text-text-primary">{formatMoney(reward, currency)}</b>
        {friendBonus > 0 && <> and they get <b className="text-text-primary">{formatMoney(friendBonus, currency)}</b></>} in wallet credit.
      </p>
      <div className="min-w-0" data-testid="referral-link" data-link={link}>
        <CopyButton value={link} />
      </div>
      <div className="card-2 p-3" data-testid="referral-calculator">
        <Slider label="Friends who order" min={1} max={20} value={friends} onChange={setFriends} />
        <p className="mt-2 text-sm text-text-secondary">
          If <b className="num text-text-primary">{friends}</b> {friends === 1 ? "friend orders" : "friends order"}: you earn <b className="num text-text-primary" data-testid="referral-calc-total">{formatMoney(referralEarnings(friends, reward), currency)}</b>
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="card-2 p-2"><div className="num text-lg font-semibold text-text-primary">{invited}</div><div className="text-xs text-text-secondary">Signed up</div></div>
        <div className="card-2 p-2"><div className="num text-lg font-semibold text-text-primary">{rewarded}</div><div className="text-xs text-text-secondary">Ordered</div></div>
        <div className="card-2 p-2"><div className="num text-lg font-semibold text-text-primary">{formatMoney(earned, currency)}</div><div className="text-xs text-text-secondary">Earned</div></div>
      </div>
    </div>
  );
}

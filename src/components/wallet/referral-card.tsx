"use client";

import { useState } from "react";
import { Gift } from "lucide-react";
import { CopyButton, Slider } from "@/components/ui/primitives";
import { referralEarnings } from "@/lib/referral-calc";
import { formatMoney } from "@/lib/money";
import { useT } from "@/components/i18n-provider";

export function ReferralCard({ code, invited, rewarded, earned, reward, friendBonus, currency, origin }: { origin: string; code: string; invited: number; rewarded: number; earned: number; reward: number; friendBonus: number; currency: string }) {
  const { t } = useT();
  const [friends, setFriends] = useState(5);
  const link = `${origin}/?ref=${code}`;
  return (
    <div className="card card-pad space-y-3" data-testid="referral-card">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary"><Gift className="h-4 w-4 text-text-muted" /> {t("wallet.ref.title")}</h2>
      <p className="text-sm text-text-secondary">
        {t("wallet.ref.pre")} <b dir="ltr" className="text-text-primary">{formatMoney(reward, currency)}</b>
        {friendBonus > 0 && <> {t("wallet.ref.friendGets")} <b dir="ltr" className="text-text-primary">{formatMoney(friendBonus, currency)}</b></>} {t("wallet.ref.post")}
      </p>
      <div className="min-w-0" data-testid="referral-link" data-link={link}>
        <CopyButton value={link} />
      </div>
      <div className="card-2 p-3" data-testid="referral-calculator">
        <Slider label={t("wallet.ref.slider")} min={1} max={20} value={friends} onChange={setFriends} />
        <p className="mt-2 text-sm text-text-secondary">
          {t("wallet.ref.if")} <b className="num text-text-primary">{friends}</b> {t(friends === 1 ? "wallet.ref.friendOrders" : "wallet.ref.friendsOrder")}: {t("wallet.ref.youEarn")} <b dir="ltr" className="num text-text-primary" data-testid="referral-calc-total">{formatMoney(referralEarnings(friends, reward), currency)}</b>
        </p>
      </div>
      <dl className="grid grid-cols-3 divide-x divide-border-subtle rtl:divide-x-reverse border-t border-border-subtle pt-3 text-center text-sm" data-testid="referral-stats">
        <div className="flex flex-col-reverse px-1"><dt className="text-xs text-text-secondary">{t("wallet.ref.signedUp")}</dt><dd className="num text-lg font-semibold text-text-primary">{invited}</dd></div>
        <div className="flex flex-col-reverse px-1"><dt className="text-xs text-text-secondary">{t("wallet.ref.ordered")}</dt><dd className="num text-lg font-semibold text-text-primary">{rewarded}</dd></div>
        <div className="flex flex-col-reverse px-1"><dt className="text-xs text-text-secondary">{t("wallet.ref.earned")}</dt><dd dir="ltr" className="num truncate text-lg font-semibold text-text-primary">{formatMoney(earned, currency)}</dd></div>
      </dl>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { Gift, Wallet } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { keepTrialServer } from "@/actions/trial";
import { formatMoney } from "@/lib/money";
import { trialBadgeParts } from "@/lib/trial";
import { pluralKey } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";

/** Compact "Free Trial: N days left" pill. Never shows the admin label. */
export function TrialBadge({ trialEndsAt, className }: { trialEndsAt: string | null; className?: string }) {
  const { t, lang } = useT();
  const p = trialBadgeParts(trialEndsAt);
  const text = p.kind === "open" ? t("dash.trial.badge") : p.kind === "ended" ? t("dash.trial.ended") : t(pluralKey(lang, "dash.trial.days", p.n), { n: p.n });
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border-subtle bg-bg-elevated px-2 py-0.5 text-[11px] font-semibold text-text-primary", className)} data-testid="trial-badge">
      <Gift className="h-3 w-3 text-status-pending" aria-hidden /> {text}
    </span>
  );
}

/** One-click conversion; on insufficient funds it swaps to a wallet top-up link. */
export function KeepTrialButton({ serverId, serverName, price, className }: { serverId: string; serverName: string; price: number; className?: string }) {
  const { t } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [needsTopUp, setNeedsTopUp] = useState(false);
  if (needsTopUp) {
    return (
      <Link href="/dashboard/wallet" className={cn("btn-primary min-h-11 justify-center text-sm sm:min-h-9", className)} data-testid="trial-topup">
        <Wallet className="h-4 w-4" /> {t("dash.trial.topup")}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={cn("btn-primary min-h-11 justify-center text-sm sm:min-h-9", className)}
      disabled={pending}
      data-testid="trial-keep"
      onClick={async () => {
        if (!(await confirm({ title: t("dash.trial.keepTitle", { name: serverName }), body: t("dash.trial.keepBody", { price: formatMoney(price, "QAR") }) }))) return;
        const r = await run(() => keepTrialServer(serverId));
        if (!r.ok && r.error.startsWith("Insufficient")) setNeedsTopUp(true);
      }}
    >
      {t("dash.trial.keep")}
    </button>
  );
}

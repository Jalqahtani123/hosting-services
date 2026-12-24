"use client";

import Link from "next/link";
import { useState } from "react";
import { Gift, Wallet } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { keepTrialServer } from "@/actions/trial";
import { formatMoney } from "@/lib/money";
import { trialBadgeText } from "@/lib/trial";
import { cn } from "@/lib/utils";

/** Compact "Free Trial: N days left" pill. Never shows the admin label. */
export function TrialBadge({ trialEndsAt, className }: { trialEndsAt: string | null; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border-subtle bg-bg-elevated px-2 py-0.5 text-[11px] font-semibold text-text-primary", className)} data-testid="trial-badge">
      <Gift className="h-3 w-3 text-status-pending" aria-hidden /> {trialBadgeText(trialEndsAt)}
    </span>
  );
}

/** One-click conversion; on insufficient funds it swaps to a wallet top-up link. */
export function KeepTrialButton({ serverId, serverName, price, className }: { serverId: string; serverName: string; price: number; className?: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [needsTopUp, setNeedsTopUp] = useState(false);
  if (needsTopUp) {
    return (
      <Link href="/dashboard/wallet" className={cn("btn-primary min-h-11 justify-center text-sm sm:min-h-9", className)} data-testid="trial-topup">
        <Wallet className="h-4 w-4" /> Top up wallet to keep it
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
        if (!(await confirm({ title: `Keep ${serverName}?`, body: `${formatMoney(price, "QAR")} is taken from your wallet for 30 days. Your world and address stay the same.` }))) return;
        const r = await run(() => keepTrialServer(serverId));
        if (!r.ok && r.error.startsWith("Insufficient")) setNeedsTopUp(true);
      }}
    >
      Keep Server &amp; Renew with QAR
    </button>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertOctagon, Archive, Download, LifeBuoy, RefreshCcw, Wallet } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { renewServer } from "@/actions/server";
import { requestWorldBackupHold } from "@/actions/lifecycle";
import { formatMoney } from "@/lib/money";
import { dateTime, formatCountdown } from "@/lib/utils";

/** Live "4d 18h" countdown — renders a static date on the server, then ticks in the browser. */
export function Countdown({ to, className }: { to: string; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className={className} suppressHydrationWarning>{now === null ? dateTime(to) : formatCountdown(new Date(to).getTime() - now)}</span>;
}

export function GraceBanner({
  serverId,
  graceEndsAt,
  monthlyPrice,
  currency,
  walletBalance,
  isOwner,
  canBilling,
  holdTicketId,
  onOpenBackups,
}: {
  serverId: string;
  graceEndsAt: string;
  monthlyPrice: number;
  currency: string;
  walletBalance: number;
  isOwner: boolean;
  canBilling: boolean;
  holdTicketId: number | null;
  onOpenBackups: () => void;
}) {
  const { run, pending } = useAction();
  const [ticket, setTicket] = useState(holdTicketId);
  const canRenew = walletBalance >= monthlyPrice;
  return (
    <div role="alert" className="banner-in rounded-2xl border border-status-offline/40 bg-status-offline/10 p-4">
      <div className="flex flex-wrap items-start gap-4">
        <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-status-offline" />
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold text-text-primary">
            Payment overdue: You have <Countdown to={graceEndsAt} className="rounded bg-status-offline/20 px-1.5 font-mono text-status-offline" /> remaining to renew or download your files
            before your server is permanently deleted.
          </div>
          <p className="mt-1 text-sm text-status-offline">
            Your server is paused until it&apos;s renewed. Deletion: {dateTime(graceEndsAt)} (Qatar time). Your world, files and backups can still be downloaded until then.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {canBilling &&
              (canRenew ? (
                <button className="btn-primary btn-sm" disabled={pending} onClick={() => run(() => renewServer(serverId))}>
                  <RefreshCcw className="h-3.5 w-3.5" /> Renew now · {formatMoney(monthlyPrice, currency)}
                </button>
              ) : (
                <Link href="/dashboard/wallet" className="btn-primary btn-sm">
                  <Wallet className="h-3.5 w-3.5" /> Top up wallet to renew ({formatMoney(monthlyPrice, currency)})
                </Link>
              ))}
            <a href={`/api/servers/${serverId}/world`} className="btn-ghost btn-sm"><Download className="h-3.5 w-3.5" /> Download world (.zip)</a>
            <button className="btn-ghost btn-sm" onClick={onOpenBackups}><Archive className="h-3.5 w-3.5" /> Backups</button>
            {isOwner &&
              (ticket ? (
                <Link href={`/dashboard/support?ticket=${ticket}`} className="btn-ghost btn-sm text-accent-primary"><LifeBuoy className="h-3.5 w-3.5" /> World hold requested · ticket #{ticket}</Link>
              ) : (
                <button
                  className="btn btn-sm border border-status-pending/40 bg-status-pending/15 text-status-pending hover:bg-status-pending/25"
                  disabled={pending}
                  onClick={async () => {
                    const r = await run(() => requestWorldBackupHold(serverId));
                    if (r.ok && r.data) setTicket(r.data.ticketId);
                  }}
                >
                  <LifeBuoy className="h-3.5 w-3.5" /> Message Owners to Hold My World Backup
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertOctagon, Archive, Download, LifeBuoy, RefreshCcw, Wallet } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { renewServer } from "@/actions/server";
import { requestWorldBackupHold } from "@/actions/lifecycle";
import { formatMoney } from "@/lib/money";
import { dateTime, formatCountdown } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";

/** Live "4d 18h" countdown — renders a static date on the server, then ticks in the browser. */
export function Countdown({ to, className }: { to: string; className?: string }) {
  const { lang } = useT();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <bdi dir="ltr" className={className} suppressHydrationWarning>{now === null ? dateTime(to, lang) : formatCountdown(new Date(to).getTime() - now)}</bdi>;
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
  const { t, lang } = useT();
  const { run, pending } = useAction();
  const [ticket, setTicket] = useState(holdTicketId);
  const canRenew = walletBalance >= monthlyPrice;
  return (
    <div role="alert" className="banner-in rounded-2xl border border-status-offline/40 bg-status-offline/10 p-4">
      <div className="flex flex-wrap items-start gap-4">
        <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-status-offline" />
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold text-text-primary">
            {t("panel.grace.pre")} <Countdown to={graceEndsAt} className="rounded bg-status-offline/20 px-1.5 font-mono text-status-offline" /> {t("panel.grace.post")}
          </div>
          <p className="mt-1 text-sm text-status-offline">
            {t("panel.grace.body", { date: dateTime(graceEndsAt, lang) })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {canBilling &&
              (canRenew ? (
                <button className="btn-primary btn-sm" disabled={pending} onClick={() => run(() => renewServer(serverId))}>
                  <RefreshCcw className="h-3.5 w-3.5" /> {t("panel.grace.renew")} · <bdi dir="ltr">{formatMoney(monthlyPrice, currency)}</bdi>
                </button>
              ) : (
                <Link href="/dashboard/wallet" className="btn-primary btn-sm">
                  <Wallet className="h-3.5 w-3.5" /> {t("panel.grace.topup")} (<bdi dir="ltr">{formatMoney(monthlyPrice, currency)}</bdi>)
                </Link>
              ))}
            <a href={`/api/servers/${serverId}/world`} className="btn-ghost btn-sm"><Download className="h-3.5 w-3.5" /> {t("panel.grace.download")}</a>
            <button className="btn-ghost btn-sm" onClick={onOpenBackups}><Archive className="h-3.5 w-3.5" /> {t("panel.tab.backups")}</button>
            {isOwner &&
              (ticket ? (
                <Link href={`/dashboard/support?ticket=${ticket}`} className="btn-ghost btn-sm text-accent-fg"><LifeBuoy className="h-3.5 w-3.5" /> {t("panel.grace.holdRequested")} · {t("panel.grace.ticket")} #{ticket}</Link>
              ) : (
                <button
                  className="btn btn-sm border border-status-pending/40 bg-status-pending/15 text-status-pending hover:bg-status-pending/25"
                  disabled={pending}
                  onClick={async () => {
                    const r = await run(() => requestWorldBackupHold(serverId));
                    if (r.ok && r.data) setTicket(r.data.ticketId);
                  }}
                >
                  <LifeBuoy className="h-3.5 w-3.5" /> {t("panel.grace.hold")}
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

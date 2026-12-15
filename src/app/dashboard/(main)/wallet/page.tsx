import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { dateTime, cn } from "@/lib/utils";
import { WalletTopUpButton } from "@/components/wallet/topup-button";
import { GatewayNotice } from "@/components/wallet/topup-modal";
import { GATEWAY_INFO, availableGateways, skipCashKeysPresent } from "@/lib/gateways";
import { topUpConfig } from "@/lib/topup";
import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/ui/primitives";
import Link from "next/link";
import { linkBase } from "@/lib/request-origin";
import { reconcilePendingSkipCash } from "@/lib/payments";
import { PAYMENT_PROOFS } from "@/lib/payment-proof";
import { referralStats } from "@/lib/referrals";
import { ReferralCard } from "@/components/wallet/referral-card";

export const metadata: Metadata = { title: "Wallet" };

const TYPE_LABEL: Record<string, string> = {
  DEPOSIT: "Deposit",
  SERVER_PURCHASE: "Server purchase",
  RENEWAL: "Renewal",
  REFUND: "Refund",
  ADMIN_ADJUSTMENT: "Adjustment",
  UPGRADE: "Plan change",
  REFERRAL_BONUS: "Referral bonus",
};

export default async function WalletPage({ searchParams }: { searchParams: Promise<{ paid?: string; cancelled?: string }> }) {
  let user = await requireUser();
  const sp = await searchParams;
  // Back from the SkipCash page: ask SkipCash (by payment id) about anything still pending before the balance is read.
  if (sp.paid && skipCashKeysPresent(process.env)) {
    const credited = await reconcilePendingSkipCash(user.id).catch((e) => (console.error("[wallet] skipcash reconcile", e), 0));
    if (credited) user = (await prisma.user.findUnique({ where: { id: user.id } })) ?? user;
  }
  const [s, txs, referral] = await Promise.all([
    getSettings(),
    prisma.walletTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 500 }),
    referralStats(user.id),
  ]);
  const gateways = availableGateways(process.env);
  const deposits = txs.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0);
  const spent = txs.filter((t) => t.amount < 0).reduce((a, t) => a - t.amount, 0);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black text-white">Wallet</h1>
      {sp.paid && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          Payment received, your wallet is credited within a few seconds. Refresh if the balance hasn&apos;t updated yet.
        </p>
      )}
      {sp.cancelled && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">Checkout was cancelled, nothing was charged.</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="card card-pad bg-gradient-to-br from-brand/15 to-accent/15">
          <div className="text-sm text-zinc-300">Account balance</div>
          <div className="mt-1 text-5xl font-black text-white">{formatMoney(user.walletBalance, s.currency)}</div>
          <div className="mt-4 flex gap-6 text-sm">
            <div><div className="text-zinc-400">Total added</div><div className="font-semibold text-emerald-400">{formatMoney(deposits, s.currency)}</div></div>
            <div><div className="text-zinc-400">Total spent</div><div className="font-semibold text-red-400">{formatMoney(spent, s.currency)}</div></div>
          </div>
          <div className="mt-6">
            <WalletTopUpButton config={topUpConfig(user, s)} />
          </div>
        </div>
        <div className="card card-pad">
          <h2 className="mb-2 font-bold text-white">Online payment</h2>
          {gateways.length === 0 ? (
            <GatewayNotice />
          ) : (
            <ul className="space-y-2 text-sm text-zinc-300" data-testid="wallet-methods">
              {gateways.map((g) => <li key={g}><b className="text-white">{GATEWAY_INFO[g].label}</b>, {GATEWAY_INFO[g].methods}</li>)}
            </ul>
          )}
          <p className="mt-4 text-xs text-zinc-500">Top-ups are automatic. Once the payment is confirmed your balance updates and a receipt shows in the ledger below. We never ask for card details in chat or tickets.</p>
        </div>
      </div>
      <div className="card card-pad border-amber-500/20" data-testid="missing-credit-help">
        <h2 className="font-bold text-white">Paid but your balance did not change?</h2>
        <p className="mt-1 text-sm text-zinc-300">
          If your bank or card was charged and your DriftPVP wallet is still the same, <Link href="/dashboard/support" className="text-brand hover:underline">open a Support Ticket</Link> and send all five of these. You can attach the screenshot right in the ticket. We check the payment and credit you.
        </p>
        <ol className="mt-3 list-decimal space-y-1 ps-5 text-sm text-zinc-300">
          {PAYMENT_PROOFS.map((p) => <li key={p}>{p}</li>)}
        </ol>
      </div>
      <ReferralCard {...referral} origin={await linkBase()} />
      <div className="card overflow-hidden">
        <div className="border-b border-white/10 px-5 py-3 font-bold text-white">Transaction ledger</div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Type</th><th>Note</th><th className="text-right">Amount</th><th className="text-right">Balance</th><th /></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap text-xs text-zinc-400">{dateTime(t.createdAt)}</td>
                  <td><span className="badge bg-white/10 text-zinc-200">{TYPE_LABEL[t.type] ?? t.type}</span></td>
                  <td className="text-zinc-300">{t.note ?? "-"}</td>
                  <td className={cn("text-right font-mono", t.amount >= 0 ? "text-emerald-400" : "text-red-400")}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, s.currency)}</td>
                  <td className="text-right font-mono text-zinc-300">{formatMoney(t.balanceAfter, s.currency)}</td>
                  <td className="text-right"><Link href={`/dashboard/receipts/${t.id}`} className="text-xs text-brand hover:underline">Receipt</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {txs.length === 0 && (
            <div className="p-5">
              <EmptyState testId="empty-transactions" icon={<Receipt className="h-7 w-7" />} title="No transactions yet">
                Add funds to deploy or renew a server. Every charge and credit shows up here.
              </EmptyState>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

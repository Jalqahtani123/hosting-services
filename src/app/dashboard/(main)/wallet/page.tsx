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
import { referralStats } from "@/lib/referrals";
import { ReferralCard } from "@/components/wallet/referral-card";
import { BankTopupCard } from "@/components/wallet/bank-topup-card";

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
  const [s, txs, referral, recentTopups] = await Promise.all([
    getSettings(),
    prisma.walletTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 500 }),
    referralStats(user.id),
    prisma.walletTopupRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const gateways = availableGateways(process.env);
  const deposits = txs.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0);
  const spent = txs.filter((t) => t.amount < 0).reduce((a, t) => a - t.amount, 0);
  return (
    <div className="space-y-6">
      <h1 className="display text-2xl">Wallet</h1>
      {sp.paid && (
        <p role="status" className="card-2 px-4 py-3 text-sm text-zinc-200">
          Payment received, your wallet is credited within a few seconds. Refresh if the balance hasn&apos;t updated yet.
        </p>
      )}
      {sp.cancelled && <p className="rounded-xl border border-ember/30 bg-ember/10 px-4 py-3 text-sm text-amber-200">Checkout was cancelled, nothing was charged.</p>}
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="card card-pad">
          <div className="eyebrow">Account balance</div>
          <div className="num mt-1 text-4xl font-semibold text-white sm:text-5xl">{formatMoney(user.walletBalance, s.currency)}</div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="card-2 p-3"><dt className="eyebrow">Total added</dt><dd className="num mt-0.5 font-semibold text-zinc-100">{formatMoney(deposits, s.currency)}</dd></div>
            <div className="card-2 p-3"><dt className="eyebrow">Total spent</dt><dd className="num mt-0.5 font-semibold text-zinc-100">{formatMoney(spent, s.currency)}</dd></div>
          </dl>
          <div className="mt-5">
            <WalletTopUpButton config={topUpConfig(user, s)} />
          </div>
        </div>
        <div className="card card-pad">
          <h2 className="eyebrow mb-3">Payment methods</h2>
          {gateways.length === 0 ? (
            <GatewayNotice />
          ) : (
            <ul className="space-y-2 text-sm text-zinc-300" data-testid="wallet-methods">
              {gateways.map((g) => <li key={g}><b className="text-white">{GATEWAY_INFO[g].label}</b>, {GATEWAY_INFO[g].methods}</li>)}
            </ul>
          )}
          <p className="mt-4 text-xs text-zinc-500">Top-ups are automatic. Once the payment is confirmed your balance updates and a receipt shows in the ledger below. We never ask for card details in chat or tickets.</p>
          <p className="mt-3 border-t border-line pt-3 text-sm text-zinc-400" data-testid="missing-credit-help">
            Paid but your balance did not change? <Link href="/dashboard/support" className="font-semibold text-white underline-offset-2 hover:underline">Open a support ticket</Link> and we will credit you.
          </p>
        </div>
      </div>
      <BankTopupCard
        currency={s.currency}
        minTopUp={s.minTopUp}
        recent={recentTopups.map((r) => ({ id: r.id, code: r.code, amount: r.amount, method: r.method, status: r.status, createdAt: r.createdAt.toISOString() }))}
      />
      <ReferralCard {...referral} origin={await linkBase()} />
      <div className="card overflow-hidden">
        <div className="border-b border-line px-5 py-3 text-sm font-semibold text-white">Transaction ledger</div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Type</th><th>Note</th><th className="text-right">Amount</th><th className="text-right">Balance</th><th /></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap text-xs text-zinc-400">{dateTime(t.createdAt)}</td>
                  <td><span className="badge border border-line bg-surface2 text-zinc-300">{TYPE_LABEL[t.type] ?? t.type}</span></td>
                  <td className="text-zinc-300">{t.note ?? "-"}</td>
                  <td className={cn("num text-right", t.amount >= 0 ? "text-zinc-100" : "text-zinc-400")}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, s.currency)}</td>
                  <td className="num text-right text-zinc-400">{formatMoney(t.balanceAfter, s.currency)}</td>
                  <td className="text-right"><Link href={`/dashboard/receipts/${t.id}`} className="text-xs text-zinc-300 underline-offset-2 hover:text-white hover:underline">Receipt</Link></td>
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

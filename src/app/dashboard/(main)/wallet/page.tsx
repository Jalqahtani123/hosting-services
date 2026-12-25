import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { dateTime, cn } from "@/lib/utils";
import { WalletTopUpButton } from "@/components/wallet/topup-button";
import { skipCashKeysPresent } from "@/lib/gateways";
import { topUpConfig } from "@/lib/topup";
import { effectiveLimits } from "@/lib/limits";
import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/ui/primitives";
import Link from "next/link";
import { linkBase } from "@/lib/request-origin";
import { reconcilePendingSkipCash } from "@/lib/payments";
import { referralStats } from "@/lib/referrals";
import { ReferralCard } from "@/components/wallet/referral-card";
import { BankTopupCard } from "@/components/wallet/bank-topup-card";
import { TransferCard } from "@/components/wallet/transfer-card";
import { listSavedRecipients } from "@/lib/wallet-recipients";
import { topupTicketIds } from "@/lib/topup-tickets";
import { ledgerTotals, isAdminFreeCredit } from "@/lib/wallet-transfer";
import { WalletCreditCard } from "@/components/admin/wallet-credit-card";

export const metadata: Metadata = { title: "Wallet" };

const TYPE_LABEL: Record<string, string> = {
  DEPOSIT: "Deposit",
  SERVER_PURCHASE: "Server purchase",
  RENEWAL: "Renewal",
  REFUND: "Refund",
  ADMIN_ADJUSTMENT: "Adjustment",
  UPGRADE: "Plan change",
  REFERRAL_BONUS: "Referral bonus",
  TRANSFER_OUT: "Transfer sent",
  TRANSFER_IN: "Transfer received",
};

export default async function WalletPage({ searchParams }: { searchParams: Promise<{ paid?: string; cancelled?: string }> }) {
  let user = await requireUser();
  const sp = await searchParams;
  // Back from the SkipCash page: ask SkipCash (by payment id) about anything still pending before the balance is read.
  if (sp.paid && skipCashKeysPresent(process.env)) {
    const credited = await reconcilePendingSkipCash(user.id).catch((e) => (console.error("[wallet] skipcash reconcile", e), 0));
    if (credited) user = (await prisma.user.findUnique({ where: { id: user.id } })) ?? user;
  }
  const [s, txs, referral, recentTopups, savedRecipients] = await Promise.all([
    getSettings(),
    prisma.walletTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 500 }),
    referralStats(user.id),
    prisma.walletTopupRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5 }),
    listSavedRecipients(user.id),
  ]);
  const { deposits, spent } = ledgerTotals(txs);
  const isAdmin = user.role === "ADMIN";
  const hasPendingTopup = recentTopups.some((r) => r.status === "PENDING");
  const ticketIds = await topupTicketIds(user.id, recentTopups.map((r) => r.code));
  return (
    <div className="space-y-6">
      <h1 className="display text-2xl">Wallet</h1>
      {sp.paid && (
        <p role="status" className="border-y border-border-subtle px-1 py-3 text-sm text-text-primary">
          Payment received, your wallet is credited within a few seconds. Refresh if the balance hasn&apos;t updated yet.
        </p>
      )}
      {sp.cancelled && <p className="rounded-xl border border-status-pending/30 bg-status-pending/10 px-4 py-3 text-sm text-status-pending">Checkout was cancelled, nothing was charged.</p>}
      <div className={cn("grid gap-4", !isAdmin && "lg:grid-cols-[3fr_2fr]")}>
        <div className="glass-surface card-pad">
          <div className="eyebrow">Account balance</div>
          <div className="num mt-1 text-4xl font-semibold tracking-tight text-text-primary sm:text-5xl">{formatMoney(user.walletBalance, s.currency)}</div>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border-subtle pt-4 text-sm">
            <div><dt className="eyebrow">Total added</dt><dd className="num mt-0.5 font-medium text-text-primary">{formatMoney(deposits, s.currency)}</dd></div>
            <div><dt className="eyebrow">Total spent</dt><dd className="num mt-0.5 font-medium text-text-primary">{formatMoney(spent, s.currency)}</dd></div>
          </dl>
          {!isAdmin && (
            <div className="mt-5">
              <WalletTopUpButton config={topUpConfig(user, s)} />
            </div>
          )}
        </div>
        {!isAdmin && (
          <div className="lg:border-s lg:border-border-subtle lg:ps-6">
            <h2 className="eyebrow mb-3">Payment methods</h2>
            <ul className="space-y-2 text-sm text-text-secondary" data-testid="wallet-methods">
              <li><b className="text-text-primary">Website ticket</b>, send a request and agree the payment in a ticket on the site</li>
              <li><b className="text-text-primary">Discord ticket</b>, agree the amount and payment with our team</li>
            </ul>
            <p className="mt-4 text-xs text-text-secondary">Your wallet is credited once we confirm your payment, and a receipt shows in the ledger below. We never ask for card details in chat or tickets.</p>
            <p className="mt-3 border-t border-border-subtle pt-3 text-sm text-text-secondary" data-testid="missing-credit-help">
              Paid but your balance did not change? <Link href="/dashboard/support" className="font-semibold text-text-primary underline-offset-2 hover:underline">Open a support ticket</Link> and we will credit you.
            </p>
          </div>
        )}
      </div>
      {isAdmin && <div className="glass-surface card-pad" data-testid="admin-free-credit"><WalletCreditCard currency={s.currency} defaultEmail={user.email} /></div>}
      {(!isAdmin || hasPendingTopup) && (
        <BankTopupCard
          currency={s.currency}
          minTopUp={s.minTopUp}
          balance={user.walletBalance}
          maxWalletCap={effectiveLimits(user, s).maxWalletCap}
          recent={recentTopups.map((r) => ({ id: r.id, code: r.code, amount: r.amount, method: r.method, status: r.status, createdAt: r.createdAt.toISOString(), ticketId: ticketIds[r.code] ?? null }))}
        />
      )}
      <TransferCard currency={s.currency} balance={user.walletBalance} recipients={savedRecipients} />
      <ReferralCard {...referral} origin={await linkBase()} />
      <div className="overflow-hidden border-t border-border-subtle">
        <div className="py-3 text-sm font-medium tracking-tight text-text-primary">Transaction ledger</div>
        {txs.length > 0 && (
          <ul className="divide-y divide-border-subtle sm:hidden" data-testid="ledger-cards">
            {txs.map((t) => (
              <li key={t.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="num text-xs text-text-secondary">{dateTime(t.createdAt)}</span>
                  <span className="badge border border-border-subtle bg-bg-inset text-text-secondary">{isAdminFreeCredit(t) ? "Admin credit (free)" : TYPE_LABEL[t.type] ?? t.type}</span>
                </div>
                {t.note && <p className="break-words text-sm text-text-secondary"><bdi>{t.note}</bdi></p>}
                <div className="flex items-baseline justify-between gap-3">
                  <bdi dir="ltr" className={cn("num font-mono text-base font-semibold tabular-nums", t.amount >= 0 ? "text-text-primary" : "text-text-secondary")}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, s.currency)}</bdi>
                  <span className="text-xs text-text-secondary">Balance <bdi dir="ltr" className="num font-mono tabular-nums">{formatMoney(t.balanceAfter, s.currency)}</bdi></span>
                </div>
                <Link href={`/dashboard/receipts/${t.id}`} className="inline-flex min-h-11 items-center text-sm text-text-secondary underline-offset-2 hover:text-text-primary hover:underline">Receipt</Link>
              </li>
            ))}
          </ul>
        )}
        <div className="table-scroll">
          <table className="data-table hidden sm:table">
            <thead><tr><th>Date</th><th>Type</th><th>Note</th><th className="text-right">Amount</th><th className="text-right">Balance</th><th /></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td className="num whitespace-nowrap text-xs text-text-secondary">{dateTime(t.createdAt)}</td>
                  <td><span className="badge border border-border-subtle bg-bg-inset text-text-secondary">{isAdminFreeCredit(t) ? "Admin credit (free)" : TYPE_LABEL[t.type] ?? t.type}</span></td>
                  <td className="text-text-secondary">{t.note ?? "-"}</td>
                  <td className={cn("num text-right", t.amount >= 0 ? "text-text-primary" : "text-text-secondary")}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, s.currency)}</td>
                  <td className="num text-right text-text-secondary">{formatMoney(t.balanceAfter, s.currency)}</td>
                  <td className="text-right"><Link href={`/dashboard/receipts/${t.id}`} className="inline-flex coarse:min-h-11 items-center text-xs text-text-secondary underline-offset-2 hover:text-text-primary hover:underline">Receipt</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {txs.length === 0 && (
            <div className="p-5">
              <EmptyState testId="empty-transactions" icon={<Receipt className="h-7 w-7" />} title="No transactions yet">
                {isAdmin ? "Use Add free credit above. Every credit and charge shows up here." : "Add funds to deploy or renew a server. Every charge and credit shows up here."}
              </EmptyState>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

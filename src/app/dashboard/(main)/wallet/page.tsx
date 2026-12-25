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
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "nav.wallet") };
}

const TYPES = ["DEPOSIT", "SERVER_PURCHASE", "RENEWAL", "REFUND", "ADMIN_ADJUSTMENT", "UPGRADE", "REFERRAL_BONUS", "TRANSFER_OUT", "TRANSFER_IN"];

export default async function WalletPage({ searchParams }: { searchParams: Promise<{ paid?: string; cancelled?: string }> }) {
  let user = await requireUser();
  const lang = await getLocale();
  const tr = (key: string, vars?: Record<string, string | number>) => t(lang, key, vars);
  const typeLabel = (type: string, free: boolean) => (free ? tr("wallet.adminCredit") : TYPES.includes(type) ? tr(`wallet.type.${type}`) : type);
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
      <h1 className="display text-2xl">{tr("nav.wallet")}</h1>
      {sp.paid && (
        <p role="status" className="border-y border-border-subtle px-1 py-3 text-sm text-text-primary">
          {tr("wallet.paid")}
        </p>
      )}
      {sp.cancelled && <p className="rounded-xl border border-status-pending/30 bg-status-pending/10 px-4 py-3 text-sm text-status-pending">{tr("wallet.cancelled")}</p>}
      <div className={cn("grid gap-4", !isAdmin && "lg:grid-cols-[3fr_2fr]")}>
        <div className="glass-surface card-pad">
          <div className="eyebrow">{tr("wallet.balance")}</div>
          <div dir="ltr" className="num mt-1 text-start text-4xl font-semibold tracking-tight text-text-primary sm:text-5xl rtl:text-end">{formatMoney(user.walletBalance, s.currency)}</div>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border-subtle pt-4 text-sm">
            <div><dt className="eyebrow">{tr("wallet.totalAdded")}</dt><dd dir="ltr" className="num mt-0.5 font-medium text-text-primary rtl:text-end">{formatMoney(deposits, s.currency)}</dd></div>
            <div><dt className="eyebrow">{tr("wallet.totalSpent")}</dt><dd dir="ltr" className="num mt-0.5 font-medium text-text-primary rtl:text-end">{formatMoney(spent, s.currency)}</dd></div>
          </dl>
          {!isAdmin && (
            <div className="mt-5">
              <WalletTopUpButton config={topUpConfig(user, s)} />
            </div>
          )}
        </div>
        {!isAdmin && (
          <div className="lg:border-s lg:border-border-subtle lg:ps-6">
            <h2 className="eyebrow mb-3">{tr("wallet.methods")}</h2>
            <ul className="space-y-2 text-sm text-text-secondary" data-testid="wallet-methods">
              <li><b className="text-text-primary">{tr("wallet.websiteTicket")}</b>{tr("wallet.websiteTicketBody")}</li>
              <li><b className="text-text-primary">{tr("wallet.discordTicket")}</b>{tr("wallet.discordTicketBody")}</li>
            </ul>
            <p className="mt-4 text-xs text-text-secondary">{tr("wallet.creditNote")}</p>
            <p className="mt-3 border-t border-border-subtle pt-3 text-sm text-text-secondary" data-testid="missing-credit-help">
              {tr("wallet.missingPre")} <Link href="/dashboard/support" className="font-semibold text-text-primary underline-offset-2 hover:underline">{tr("wallet.missingLink")}</Link> {tr("wallet.missingPost")}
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
          lang={lang}
          recent={recentTopups.map((r) => ({ id: r.id, code: r.code, amount: r.amount, method: r.method, status: r.status, createdAt: r.createdAt.toISOString(), ticketId: ticketIds[r.code] ?? null }))}
        />
      )}
      <TransferCard currency={s.currency} balance={user.walletBalance} recipients={savedRecipients} />
      <ReferralCard {...referral} origin={await linkBase()} />
      <div className="overflow-hidden border-t border-border-subtle">
        <div className="py-3 text-sm font-medium tracking-tight text-text-primary">{tr("wallet.ledger")}</div>
        {txs.length > 0 && (
          <ul className="divide-y divide-border-subtle sm:hidden" data-testid="ledger-cards">
            {txs.map((x) => (
              <li key={x.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="num text-xs text-text-secondary">{dateTime(x.createdAt, lang)}</span>
                  <span className="badge border border-border-subtle bg-bg-inset text-text-secondary">{typeLabel(x.type, isAdminFreeCredit(x))}</span>
                </div>
                {x.note && <p className="break-words text-sm text-text-secondary"><bdi>{x.note}</bdi></p>}
                <div className="flex items-baseline justify-between gap-3">
                  <bdi dir="ltr" className={cn("num font-mono text-base font-semibold tabular-nums", x.amount >= 0 ? "text-text-primary" : "text-text-secondary")}>{x.amount >= 0 ? "+" : ""}{formatMoney(x.amount, s.currency)}</bdi>
                  <span className="text-xs text-text-secondary">{tr("wallet.balanceShort")} <bdi dir="ltr" className="num font-mono tabular-nums">{formatMoney(x.balanceAfter, s.currency)}</bdi></span>
                </div>
                <Link href={`/dashboard/receipts/${x.id}`} className="inline-flex min-h-11 items-center text-sm text-text-secondary underline-offset-2 hover:text-text-primary hover:underline">{tr("wallet.receipt")}</Link>
              </li>
            ))}
          </ul>
        )}
        <div className="table-scroll">
          <table className="data-table hidden sm:table">
            <thead><tr><th>{tr("wallet.date")}</th><th>{tr("wallet.type")}</th><th>{tr("wallet.note")}</th><th className="text-end">{tr("wallet.amount")}</th><th className="text-end">{tr("wallet.balanceShort")}</th><th /></tr></thead>
            <tbody>
              {txs.map((x) => (
                <tr key={x.id}>
                  <td className="num whitespace-nowrap text-xs text-text-secondary">{dateTime(x.createdAt, lang)}</td>
                  <td><span className="badge border border-border-subtle bg-bg-inset text-text-secondary">{typeLabel(x.type, isAdminFreeCredit(x))}</span></td>
                  <td className="text-text-secondary">{x.note ?? "-"}</td>
                  <td className={cn("num text-end", x.amount >= 0 ? "text-text-primary" : "text-text-secondary")}><bdi dir="ltr">{x.amount >= 0 ? "+" : ""}{formatMoney(x.amount, s.currency)}</bdi></td>
                  <td className="num text-end text-text-secondary"><bdi dir="ltr">{formatMoney(x.balanceAfter, s.currency)}</bdi></td>
                  <td className="text-end"><Link href={`/dashboard/receipts/${x.id}`} className="inline-flex coarse:min-h-11 items-center text-xs text-text-secondary underline-offset-2 hover:text-text-primary hover:underline">{tr("wallet.receipt")}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {txs.length === 0 && (
            <div className="p-5">
              <EmptyState testId="empty-transactions" icon={<Receipt className="h-7 w-7" />} title={tr("dash.board.noTx")}>
                {isAdmin ? tr("wallet.emptyAdmin") : tr("wallet.empty")}
              </EmptyState>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

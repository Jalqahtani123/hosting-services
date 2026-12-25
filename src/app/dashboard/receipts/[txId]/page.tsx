import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser, isStaff } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { fullDateTime } from "@/lib/utils";
import { GATEWAY_NAME, parseGatewayReference } from "@/lib/gateways";
import { PrintButton } from "@/components/print-button";
import Link from "next/link";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "dash.receipt.title") };
}

const TYPES = ["DEPOSIT", "SERVER_PURCHASE", "RENEWAL", "REFUND", "ADMIN_ADJUSTMENT", "TRANSFER_OUT", "TRANSFER_IN", "UPGRADE", "REFERRAL_BONUS"];

/** Printable QAR receipt for any wallet transaction (owner or staff). */
export default async function ReceiptPage({ params }: { params: Promise<{ txId: string }> }) {
  const { txId } = await params;
  const viewer = await requireUser();
  const lang = await getLocale();
  const tr = (key: string, vars?: Record<string, string | number>) => t(lang, key, vars);
  const typeLabel = (type: string) => (TYPES.includes(type) ? tr(`dash.receipt.type.${type}`) : type);
  const [tx, s] = await Promise.all([
    prisma.walletTransaction.findUnique({ where: { id: txId }, include: { user: { select: { name: true, email: true } }, server: { select: { name: true } } } }),
    getSettings(),
  ]);
  if (!tx || (tx.userId !== viewer.id && !isStaff(viewer))) notFound();
  const lines = Array.isArray(tx.details) && tx.details.length ? (tx.details as { label: string; amount: number }[]) : [{ label: tx.note ?? typeLabel(tx.type), amount: Math.abs(tx.amount) }];
  const total = Math.abs(tx.amount);
  const credit = tx.amount > 0;
  const gateway = tx.type === "DEPOSIT" ? parseGatewayReference(tx.reference) : null;
  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang} className="min-h-screen bg-zinc-100 px-4 py-10 text-zinc-900 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex justify-between print:hidden">
          <Link href="/dashboard/wallet" className="rounded-lg px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-200"><span className="rtl:hidden">←</span><span className="hidden rtl:inline">→</span> {tr("dash.receipt.back")}</Link>
          <PrintButton />
        </div>
        <article className="rounded-2xl bg-white p-8 shadow-sm print:shadow-none" data-testid="receipt">
          <header className="flex items-start justify-between border-b border-zinc-200 pb-6">
            <div>
              <div className="text-2xl font-semibold">{s.brandName}</div>
              <div className="text-sm text-zinc-500">{tr("dash.receipt.tagline")}</div>
            </div>
            <div className="text-end text-sm">
              <h1 className="text-lg font-semibold">{credit ? tr("dash.receipt.receipt") : tr("dash.receipt.invoice")}</h1>
              <div dir="ltr" className="font-mono text-zinc-500">#{tx.id.slice(-10).toUpperCase()}</div>
              <div className="text-zinc-500">{fullDateTime(tx.createdAt, lang)} ({tr("dash.receipt.tz")})</div>
            </div>
          </header>
          <section className="grid grid-cols-2 gap-4 py-6 text-sm">
            <div>
              <div className="text-xs uppercase tracking-wide text-zinc-500">{tr("dash.receipt.billedTo")}</div>
              <div className="font-semibold">{tx.user.name ?? tx.user.email}</div>
              <div dir="ltr" className="text-zinc-600 text-start">{tx.user.email}</div>
            </div>
            <div className="text-end">
              <div className="text-xs uppercase tracking-wide text-zinc-500">{tr("wallet.type")}</div>
              <div className="font-semibold">{typeLabel(tx.type)}</div>
              {tx.server && <div className="text-zinc-600">{tr("dash.receipt.server")} <bdi>{tx.server.name}</bdi></div>}
              {gateway && <div className="text-zinc-600" data-testid="receipt-provider">{tr("dash.receipt.paidVia")} {GATEWAY_NAME[gateway.provider]}</div>}
              {tx.reference && <div dir="ltr" className="break-all font-mono text-xs text-zinc-500" data-testid="receipt-reference">{tr("dash.receipt.ref")} {gateway ? gateway.ref : tx.reference}</div>}
            </div>
          </section>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-start text-xs uppercase tracking-wide text-zinc-500">
                <th className="py-2 text-start">{tr("dash.receipt.description")}</th>
                <th className="py-2 text-end">{tr("wallet.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-b border-zinc-100">
                  <td className="py-2">{l.label}</td>
                  <td dir="ltr" className={`py-2 text-end tabular-nums ${l.amount < 0 ? "text-zinc-600" : ""}`}>{l.amount < 0 ? "−" : ""}{formatMoney(Math.abs(l.amount), s.currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="pt-4 text-end font-semibold">{credit ? tr("dash.receipt.credited") : tr("dash.receipt.totalPaid")}</td>
                <td dir="ltr" className="pt-4 text-end text-lg font-semibold tabular-nums">{formatMoney(total, s.currency)}</td>
              </tr>
              <tr>
                <td className="pt-1 text-end text-zinc-500">{tr("dash.receipt.after")}</td>
                <td dir="ltr" className="pt-1 text-end tabular-nums text-zinc-500">{formatMoney(tx.balanceAfter, s.currency)}</td>
              </tr>
            </tfoot>
          </table>
          <footer className="mt-8 border-t border-zinc-200 pt-4 text-xs text-zinc-500">
            {gateway ? tr("dash.receipt.paidOnline", { gateway: GATEWAY_NAME[gateway.provider] }) : tr("dash.receipt.paidWallet")} {tr("dash.receipt.allIn", { currency: s.currency })} {tr("dash.receipt.keep")}
          </footer>
        </article>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { parseMonth, revenueByType, serverChurn, shiftMonth, topCustomers, utilization, REVENUE_TYPES } from "@/lib/monthly-report";
import { PrintButton } from "@/components/admin/print-button";

export const metadata: Metadata = { title: "Monthly report" };
export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { SERVER_PURCHASE: "New server purchases", RENEWAL: "Renewals", UPGRADE: "Upgrades" };

export default async function MonthlyReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const { key, start, end } = parseMonth(sp.month, new Date());
  const [s, txs, serversTouched, activeNow] = await Promise.all([
    getSettings(),
    prisma.walletTransaction.findMany({
      where: { type: { in: [...REVENUE_TYPES] }, createdAt: { gte: start, lt: end } },
      select: { type: true, amount: true, userId: true, user: { select: { email: true } } },
    }),
    prisma.server.findMany({
      where: { OR: [{ createdAt: { gte: start, lt: end } }, { deletedAt: { gte: start, lt: end } }], staffOnly: false },
      select: { id: true, createdAt: true, deletedAt: true, status: true, billingState: true },
    }),
    prisma.server.count({ where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" }, staffOnly: false } }),
  ]);
  const rev = revenueByType(txs.map((t) => ({ type: t.type, amount: t.amount, userId: t.userId, userEmail: t.user.email })));
  const top = topCustomers(txs.map((t) => ({ type: t.type, amount: t.amount, userId: t.userId, userEmail: t.user.email })), 10);
  const churn = serverChurn(serversTouched, start, end);
  const spots = utilization(activeNow, s.maxCustomerSpots);
  const label = start.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <div className="space-y-6" data-testid="monthly-report">
      <style>{`@media print {
  body * { visibility: hidden !important; }
  #monthly-report-sheet, #monthly-report-sheet * { visibility: visible !important; }
  #monthly-report-sheet { position: absolute; left: 0; top: 0; width: 100%; background: #fff; color: #000; }
  #monthly-report-sheet * { color: #000 !important; background: transparent !important; border-color: #999 !important; }
  html, body { background: #fff !important; }
  @page { margin: 14mm; }
}`}</style>
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <h1 className="display text-2xl">Monthly report</h1>
          <p className="text-sm text-text-secondary">Revenue, server growth and utilization for one calendar month (UTC).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`?month=${shiftMonth(key, -1)}`} className="btn-ghost btn-sm">← Prev</Link>
          <form className="flex items-center gap-2">
            <input className="input !w-auto" type="month" name="month" defaultValue={key} aria-label="Report month" data-testid="report-month" />
            <button className="btn-ghost btn-sm">Show</button>
          </form>
          <Link href={`?month=${shiftMonth(key, 1)}`} className="btn-ghost btn-sm">Next →</Link>
          <PrintButton />
        </div>
      </div>

      <div id="monthly-report-sheet" className="card card-pad space-y-6 print:border-0 print:bg-none print:bg-transparent print:p-0 print:text-text-primary">
        <header>
          <h2 className="text-xl font-semibold text-text-primary print:text-text-primary">{s.brandName}, monthly report</h2>
          <p className="text-sm text-text-secondary print:text-text-secondary">{label} · amounts in {s.currency}</p>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Revenue" value={formatMoney(rev.total, s.currency)} testid="report-revenue" />
          <Stat label="New servers" value={String(churn.created)} testid="report-new" />
          <Stat label="Churned / deleted" value={String(churn.churned)} testid="report-churn" />
          <Stat label="Spot utilization (now)" value={`${spots.used} / ${spots.max} (${spots.percent}%)`} testid="report-spots" />
        </section>

        <section>
          <h3 className="mb-2 font-semibold text-text-primary print:text-text-primary">Revenue by type</h3>
          <div className="table-scroll">
            <table className="data-table w-full print:text-text-primary">
              <thead><tr><th>Type</th><th className="text-right">Transactions</th><th className="text-right">Revenue</th></tr></thead>
              <tbody>
                {rev.rows.map((r) => (
                  <tr key={r.type}><td>{TYPE_LABEL[r.type] ?? r.type}</td><td className="text-right tabular-nums">{r.count}</td><td className="text-right tabular-nums">{formatMoney(r.revenue, s.currency)}</td></tr>
                ))}
                {!rev.rows.length && <tr><td colSpan={3} className="py-4 text-center text-text-secondary">No revenue recorded this month.</td></tr>}
              </tbody>
              {rev.rows.length > 0 && <tfoot><tr><td className="font-semibold">Total</td><td /><td className="text-right font-semibold tabular-nums">{formatMoney(rev.total, s.currency)}</td></tr></tfoot>}
            </table>
          </div>
        </section>

        <section>
          <h3 className="mb-2 font-semibold text-text-primary print:text-text-primary">Top customers by spend</h3>
          <div className="table-scroll">
            <table className="data-table w-full print:text-text-primary">
              <thead><tr><th>#</th><th>Customer</th><th className="text-right">Orders</th><th className="text-right">Spend</th></tr></thead>
              <tbody>
                {top.map((c, i) => (
                  <tr key={c.userId}><td className="tabular-nums">{i + 1}</td><td>{c.email}</td><td className="text-right tabular-nums">{c.orders}</td><td className="text-right tabular-nums">{formatMoney(c.spend, s.currency)}</td></tr>
                ))}
                {!top.length && <tr><td colSpan={4} className="py-4 text-center text-text-secondary">No customer spend this month.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, testid }: { label: string; value: string; testid: string }) {
  return (
    <div className="rounded-xl border border-border-subtle p-4 print:border-border-strong">
      <div className="text-xs uppercase tracking-wide text-text-secondary print:text-text-secondary">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary print:text-text-primary" data-testid={testid}>{value}</div>
    </div>
  );
}

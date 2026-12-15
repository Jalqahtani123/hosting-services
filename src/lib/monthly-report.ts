/** Pure aggregation + month helpers for the printable admin monthly report. */

export type ReportTx = { type: string; amount: number; userId: string; userEmail?: string | null };
export type ReportServer = { id: string; createdAt: Date; deletedAt?: Date | null; status: string; billingState: string };

/** Parse "YYYY-MM"; invalid / missing → the fallback month. Returns UTC bounds (start inclusive, end exclusive). */
export function parseMonth(input: string | undefined | null, fallback: Date): { key: string; start: Date; end: Date } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(input ?? "");
  const y = m ? Number(m[1]) : fallback.getUTCFullYear();
  const mo = m ? Number(m[2]) : fallback.getUTCMonth() + 1;
  return { key: `${y}-${String(mo).padStart(2, "0")}`, start: new Date(Date.UTC(y, mo - 1, 1)), end: new Date(Date.UTC(y, mo, 1)) };
}

export function shiftMonth(key: string, delta: number): string {
  const { start } = parseMonth(key, new Date());
  const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Wallet-ledger types that count as revenue (money customers spent). Wallet debits are negative → revenue = -amount. */
export const REVENUE_TYPES = ["SERVER_PURCHASE", "RENEWAL", "UPGRADE"] as const;

export type RevenueRow = { type: string; revenue: number; count: number };

export function revenueByType(txs: ReportTx[]): { rows: RevenueRow[]; total: number } {
  const map = new Map<string, RevenueRow>();
  for (const t of txs) {
    if (!(REVENUE_TYPES as readonly string[]).includes(t.type)) continue;
    const row = map.get(t.type) ?? { type: t.type, revenue: 0, count: 0 };
    row.revenue += -t.amount;
    row.count += 1;
    map.set(t.type, row);
  }
  const rows = [...map.values()].sort((a, b) => b.revenue - a.revenue);
  return { rows, total: rows.reduce((s, r) => s + r.revenue, 0) };
}

export type TopCustomer = { userId: string; email: string; spend: number; orders: number };

export function topCustomers(txs: ReportTx[], limit = 10): TopCustomer[] {
  const map = new Map<string, TopCustomer>();
  for (const t of txs) {
    if (!(REVENUE_TYPES as readonly string[]).includes(t.type)) continue;
    const c = map.get(t.userId) ?? { userId: t.userId, email: t.userEmail ?? t.userId, spend: 0, orders: 0 };
    c.spend += -t.amount;
    c.orders += 1;
    map.set(t.userId, c);
  }
  return [...map.values()].filter((c) => c.spend > 0).sort((a, b) => b.spend - a.spend || a.email.localeCompare(b.email)).slice(0, limit);
}

/** Servers created / churned inside [start, end). Churned = deleted or terminated with a recorded end date in the month. */
export function serverChurn(servers: ReportServer[], start: Date, end: Date) {
  const inMonth = (d: Date | null | undefined) => !!d && d >= start && d < end;
  return {
    created: servers.filter((s) => inMonth(s.createdAt)).length,
    churned: servers.filter((s) => (s.status === "TERMINATED" || s.billingState === "DELETED") && inMonth(s.deletedAt)).length,
  };
}

export function utilization(used: number, max: number): { used: number; max: number; percent: number } {
  const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return { used, max, percent };
}

import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader, SectionCard, EmptyPanel } from "@/components/admin/kit";
import { CreditButton, ManualTopupForm } from "@/components/admin/topup-actions";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { dateTime, cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { buildTopupWhere, maskedCardLabel, type CreditStatus, type TopupFilter } from "@/lib/topup-audit";

export const metadata: Metadata = { title: "Wallet Top-Ups & Card Audit" };

const PAGE = 50;

const STATUS: Record<CreditStatus, { label: string; cls: string }> = {
  PAID_CREDITED: { label: "Paid, credited", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  PAID_UNCREDITED: { label: "Paid, wallet not credited", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
  PENDING: { label: "Pending", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  FAILED: { label: "Failed", cls: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30" },
};

export default async function TopupsPage({ searchParams }: { searchParams: Promise<{ q?: string; filter?: string; page?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const filter: TopupFilter = sp.filter === "uncredited" ? "uncredited" : "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const where = buildTopupWhere(sp.q, filter);
  const [rows, total, uncreditedCount] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include: { user: { select: { email: true, name: true } } } }),
    prisma.payment.count({ where }),
    prisma.payment.count({ where: { creditStatus: "PAID_UNCREDITED" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (over: { filter?: TopupFilter; page?: number }) => {
    const f = over.filter ?? filter;
    const qs = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(f === "uncredited" ? { filter: f } : {}), ...(over.page && over.page > 1 ? { page: String(over.page) } : {}) }).toString();
    return qs ? `?${qs}` : "?";
  };
  const credit = (r: (typeof rows)[number]) =>
    r.creditStatus === "PAID_UNCREDITED" ? <CreditButton paymentId={r.id} label={`+${formatMoney(r.amount, r.currency)}`} email={r.user.email} /> : null;
  const badge = (s: CreditStatus) => <span className={cn("badge border", STATUS[s].cls)}>{STATUS[s].label}</span>;

  return (
    <div className="space-y-5">
      <PageHeader title="Wallet Top-Ups & Card Audit">Every online and manual top-up with the card brand and last 4 digits only. Full card numbers are never stored. {total} record(s).</PageHeader>
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} className="input min-w-0 basis-full sm:max-w-md sm:flex-1 sm:basis-0" placeholder="Card last 4 (•••• 1234), email, username, QAR amount, reference…" aria-label="Search top-ups" data-testid="topup-search" />
        {filter === "uncredited" && <input type="hidden" name="filter" value="uncredited" />}
        <button className="btn-ghost">Search</button>
        <Link href={href({ filter: filter === "uncredited" ? "all" : "uncredited", page: 1 })} className={cn("btn-ghost", filter === "uncredited" && "!border-red-500/40 !text-red-300")} data-testid="filter-uncredited" aria-pressed={filter === "uncredited"}>
          Paid — Wallet Not Credited ({uncreditedCount})
        </Link>
      </form>

      <div className="card table-scroll hidden md:block">
        <table className="data-table min-w-[56rem]">
          <thead><tr><th>When</th><th>Customer</th><th>Amount</th><th>Card</th><th>Reference</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs text-zinc-400">{dateTime(r.paidAt ?? r.createdAt)}</td>
                <td className="text-sm"><div className="text-zinc-100">{r.user.name ?? r.user.email}</div><div className="text-xs text-zinc-500">{r.user.email}</div></td>
                <td className="num whitespace-nowrap">{formatMoney(r.amount, r.currency)}</td>
                <td className="whitespace-nowrap font-mono text-xs">{maskedCardLabel(r.cardLast4, r.cardBrand)}</td>
                <td className="max-w-[14rem] break-all font-mono text-xs text-zinc-400">{r.provider.toLowerCase()}:{r.providerRef}</td>
                <td>{badge(r.creditStatus)}{r.adminNote && <div className="mt-1 max-w-xs text-xs text-zinc-500">{r.adminNote}</div>}</td>
                <td className="text-right">{credit(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <EmptyPanel title="No top-ups match">Try a different search or clear the filter.</EmptyPanel>}
      </div>

      <div className="space-y-3 md:hidden" data-testid="topup-cards">
        {rows.map((r) => (
          <div key={r.id} className="card card-pad space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><div className="truncate text-sm font-medium text-zinc-100">{r.user.name ?? r.user.email}</div><div className="truncate text-xs text-zinc-500">{r.user.email}</div></div>
              <div className="num shrink-0 font-semibold text-white">{formatMoney(r.amount, r.currency)}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">{badge(r.creditStatus)}<span className="font-mono text-xs">{maskedCardLabel(r.cardLast4, r.cardBrand)}</span></div>
            <div className="break-all font-mono text-[11px] text-zinc-500">{r.provider.toLowerCase()}:{r.providerRef}</div>
            <div className="text-xs text-zinc-500">{dateTime(r.paidAt ?? r.createdAt)}</div>
            {r.adminNote && <div className="text-xs text-zinc-500">{r.adminNote}</div>}
            {credit(r)}
          </div>
        ))}
        {rows.length === 0 && <EmptyPanel title="No top-ups match">Try a different search or clear the filter.</EmptyPanel>}
      </div>

      <div className="flex items-center justify-between text-sm text-zinc-400">
        <span>Page {page} of {pages}</span>
        <div className="flex gap-2">
          {page > 1 && <Link className="btn-ghost btn-sm" href={href({ page: page - 1 })}>← Newer</Link>}
          {page < pages && <Link className="btn-ghost btn-sm" href={href({ page: page + 1 })}>Older →</Link>}
        </div>
      </div>

      <SectionCard title="Log Verified Manual Top-Up">
        <p className="mb-3 text-xs text-zinc-400">Credits the wallet once for a payment you verified yourself. Enter only the last 4 card digits. Each reference can be used a single time.</p>
        <ManualTopupForm />
      </SectionCard>
    </div>
  );
}

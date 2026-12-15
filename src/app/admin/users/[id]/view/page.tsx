import Link from "next/link";
import { serverScope } from "@/lib/staff-scope";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, EyeOff, ShieldAlert } from "lucide-react";
import { pageGate } from "@/lib/page-gate";
import { maskEmailForStaff, maskIp, maskWalletForStaff } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { dateTime, shortDate } from "@/lib/utils";
import { StatusBadge } from "@/components/ui/status";
import { SOFTWARE_INFO } from "@/lib/minecraft";

export const metadata: Metadata = { title: "Inspect customer panel" };

function Hidden() {
  return <span className="badge border border-white/10 bg-white/5 text-zinc-400"><EyeOff className="h-3 w-3" /> Hidden by Admin</span>;
}

export default async function InspectCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user: viewer, perms } = await pageGate("canViewAllServers");
  const isAdmin = viewer.role === "ADMIN";
  const [s, u] = await Promise.all([
    getSettings(),
    prisma.user.findUnique({
      where: { id },
      include: {
        servers: { where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, ...serverScope(viewer) }, include: { plan: { select: { name: true } }, node: { select: { name: true, flag: true } } }, orderBy: { createdAt: "desc" } },
        walletTransactions: { orderBy: { createdAt: "desc" }, take: 30 },
        tickets: { where: { status: { in: ["OPEN", "PENDING"] } }, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, subject: true, category: true, status: true, updatedAt: true } },
      },
    }),
  ]);
  if (!u) notFound();
  const email = isAdmin ? u.email : maskEmailForStaff(u.email, perms);
  const balance = maskWalletForStaff(u.walletBalance, perms);
  const walletVisible = perms.canViewWalletBalances;
  return (
    <div className="space-y-6" data-testid="inspect-view">
      <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to users</Link>
      <div role="note" className="flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100" data-testid="readonly-banner">
        <ShieldAlert className="h-5 w-5 shrink-0" />
        <span><b>Read-only view</b> — nothing here can be changed.</span>
      </div>
      <div>
        <h1 className="text-2xl font-black text-white">{u.name ?? email}</h1>
        <p className="text-sm text-zinc-400">{email} · joined {shortDate(u.createdAt)}</p>
      </div>

      <section className="card card-pad space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-white">Servers ({u.servers.length})</h2>
          <span className="text-sm text-zinc-400">Wallet {balance === null ? <Hidden /> : <b className="text-white">{formatMoney(balance, s.currency)}</b>}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Server</th><th>Status</th><th>Address</th><th>Plan</th><th>Expires</th></tr></thead>
            <tbody>
              {u.servers.map((x) => (
                <tr key={x.id}>
                  <td><div className="font-medium text-white">{x.name}</div><div className="text-xs text-zinc-500">{SOFTWARE_INFO[x.software as keyof typeof SOFTWARE_INFO]?.label} {x.version} · {x.ramGb} GB</div></td>
                  <td><StatusBadge status={x.status} /></td>
                  <td className="font-mono text-xs">{maskIp(x.numericIp, perms) ?? "—"}:{x.port ?? "—"}</td>
                  <td className="text-sm text-zinc-300">{x.plan?.name ?? `${x.ramGb} GB custom`}</td>
                  <td className="text-xs text-zinc-400">{shortDate(x.expiresAt)}</td>
                </tr>
              ))}
              {u.servers.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-zinc-500">No servers.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card card-pad space-y-3">
        <h2 className="font-bold text-white">Wallet ledger</h2>
        {!walletVisible ? (
          <p className="text-sm text-zinc-400"><Hidden /> <span className="ms-2">Your Admin has not granted access to wallet details.</span></p>
        ) : (
          <ul className="divide-y divide-white/5 text-sm">
            {u.walletTransactions.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0"><span className="block text-zinc-200">{t.note ?? t.type}</span><span className="text-xs text-zinc-500">{t.type} · {dateTime(t.createdAt)}</span></span>
                <span className={`shrink-0 font-mono tabular-nums ${t.amount >= 0 ? "text-emerald-400" : "text-red-400"}`}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, s.currency)}</span>
              </li>
            ))}
            {u.walletTransactions.length === 0 && <li className="py-3 text-zinc-500">No transactions.</li>}
          </ul>
        )}
      </section>

      <section className="card card-pad space-y-3">
        <h2 className="font-bold text-white">Open tickets ({u.tickets.length})</h2>
        <ul className="divide-y divide-white/5 text-sm">
          {u.tickets.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate text-zinc-200">#{t.id} {t.subject}<span className="ms-2 text-xs text-zinc-500">{t.category}</span></span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-zinc-500"><StatusBadge status={t.status} />{dateTime(t.updatedAt)}</span>
            </li>
          ))}
          {u.tickets.length === 0 && <li className="py-3 text-zinc-500">No open tickets.</li>}
        </ul>
      </section>
    </div>
  );
}

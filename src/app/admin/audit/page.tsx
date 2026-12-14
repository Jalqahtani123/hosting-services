import Link from "next/link";
import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { dateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log" };

const PAGE = 50;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; q?: string; page?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.AuditLogWhereInput = {
    ...(sp.action ? { action: { startsWith: sp.action } } : {}),
    ...(sp.q ? { OR: [{ targetId: sp.q }, { actor: { email: { contains: sp.q, mode: "insensitive" } } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include: { actor: { select: { name: true, email: true } } } }),
    prisma.auditLog.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.action ? { action: sp.action } : {}), ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-white">Audit log</h1>
        <p className="text-sm text-zinc-400">Every wallet adjustment, user edit, password reset, reassignment, suspension and settings change. {total} event(s).</p>
      </div>
      <form className="flex flex-wrap gap-2">
        <select name="action" defaultValue={sp.action ?? ""} className="input !w-auto" aria-label="Action">
          <option value="">All actions</option>
          {["wallet", "user", "server", "capacity", "settings", "appearance", "plan", "addon", "preset", "node", "promo", "ticket"].map((a) => <option key={a} value={a}>{a}.*</option>)}
        </select>
        <input name="q" defaultValue={sp.q ?? ""} className="input max-w-xs" placeholder="Actor email or target id" aria-label="Search" />
        <button className="btn-ghost">Filter</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="data-table">
          <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs text-zinc-400">{dateTime(r.createdAt)}</td>
                <td className="text-sm">{r.actor ? r.actor.name ?? r.actor.email : <span className="text-zinc-500">system</span>}</td>
                <td><span className="font-mono text-xs text-brand">{r.action}</span></td>
                <td className="font-mono text-xs text-zinc-400">{r.targetType}{r.targetId ? `:${r.targetId.slice(0, 12)}` : ""}</td>
                <td><pre className="max-w-md overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] text-zinc-300">{r.details ? JSON.stringify(r.details) : ""}</pre></td>
                <td className="font-mono text-xs text-zinc-500">{r.ip ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-zinc-400">
        <span>Page {page} of {pages}</span>
        <div className="flex gap-2">
          {page > 1 && <Link className="btn-ghost btn-sm" href={qs(page - 1)}>← Newer</Link>}
          {page < pages && <Link className="btn-ghost btn-sm" href={qs(page + 1)}>Older →</Link>}
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/kit";
import type { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { dateTime } from "@/lib/utils";
import { maskIp, permissionsFor } from "@/lib/rbac-types";
import { auditDetailsPreview } from "@/lib/audit-details";

export const metadata: Metadata = { title: "Audit log" };

const PAGE = 50;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; q?: string; page?: string; actor?: string }> }) {
  const me = await requireAdmin();
  // Full IPs are for the ADMIN only; the same helper masks them for any staff role.
  const perms = permissionsFor(me);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const auditDetailIds: Prisma.AuditLogWhereInput[] = [];
  if (sp.q) {
    const like = `%${sp.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const hits = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "AuditLog" WHERE details::text ILIKE ${like} ORDER BY "createdAt" DESC LIMIT 500`;
    if (hits.length) auditDetailIds.push({ id: { in: hits.map((h) => h.id) } });
  }
  const where: Prisma.AuditLogWhereInput = {
    ...(sp.action ? { action: { startsWith: sp.action } } : {}),
    ...(sp.actor === "CUSTOMERS" ? { actor: { is: { role: "USER" as const } } } : sp.actor ? { actorId: sp.actor } : {}),
    ...(sp.q
      ? {
          OR: [
            { action: { contains: sp.q, mode: "insensitive" } },
            { targetId: { contains: sp.q, mode: "insensitive" } },
            { targetType: { contains: sp.q, mode: "insensitive" } },
            { actor: { is: { email: { contains: sp.q, mode: "insensitive" } } } },
            // free text inside the JSON details (stored as jsonb → search its text form)
            ...auditDetailIds,
          ],
        }
      : {}),
  };
  const [teamMembers, actorRow] = await Promise.all([
    prisma.user.findMany({ where: { role: { in: ["ADMIN", "STAFF"] } }, select: { id: true, name: true, email: true, role: true, staffTitle: true }, orderBy: [{ role: "asc" }, { createdAt: "asc" }] }),
    sp.actor && sp.actor !== "CUSTOMERS" ? prisma.user.findUnique({ where: { id: sp.actor }, select: { id: true, name: true, email: true, role: true, staffTitle: true, isActive: true } }) : Promise.resolve(null),
  ]);
  const activity = actorRow
    ? await prisma.auditLog.groupBy({ by: ["action"], where: { actorId: actorRow.id }, _count: { _all: true }, _max: { createdAt: true }, orderBy: { _count: { action: "desc" } }, take: 12 })
    : [];
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include: { actor: { select: { name: true, email: true } } } }),
    prisma.auditLog.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.action ? { action: sp.action } : {}), ...(sp.actor ? { actor: sp.actor } : {}), ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;
  return (
    <div className="space-y-5">
      <PageHeader title="Audit log">Every wallet adjustment, user edit, password reset, reassignment, suspension and settings change. {total} event(s).</PageHeader>
      <form className="flex flex-wrap gap-2">
        <select name="action" defaultValue={sp.action ?? ""} className="input !w-auto" aria-label="Action">
          <option value="">All actions</option>
          {["wallet", "user", "staff", "server", "capacity", "settings", "appearance", "plan", "addon", "preset", "node", "network", "crafty", "dns", "promo", "ticket"].map((a) => <option key={a} value={a}>{a}.*</option>)}
          <option value="ADMIN_">ADMIN_* (account &amp; record deletions)</option>
        </select>
        <select name="actor" defaultValue={sp.actor ?? ""} className="input !w-auto" aria-label="Actor" data-testid="audit-actor">
          <option value="">All actors</option>
          <option value="CUSTOMERS">Customers</option>
          {teamMembers.map((m) => <option key={m.id} value={m.id}>{m.name ?? m.email} · {m.role === "ADMIN" ? "Owner" : m.staffTitle ?? "Staff"}</option>)}
        </select>
        <input name="q" defaultValue={sp.q ?? ""} className="input min-w-0 max-w-sm flex-1" placeholder="Search action, target id, details, actor email…" data-testid="audit-search" aria-label="Search" />
        <button className="btn-ghost">Filter</button>
      </form>
      {actorRow && (
        <div className="card card-pad space-y-3" data-testid="staff-activity">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-text-primary">{actorRow.name ?? actorRow.email}</h2>
              <p className="text-xs text-text-secondary">{actorRow.role === "ADMIN" ? "Owner" : actorRow.staffTitle ?? "Staff member"}{actorRow.isActive ? "" : " · suspended"} · activity summary</p>
            </div>
            <span className="badge bg-bg-elevated tabular-nums">{total} event(s)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {activity.map((a) => (
              <Link key={a.action} href={`?${new URLSearchParams({ actor: actorRow.id, action: a.action })}`} className="rounded-xl border border-border-subtle px-3 py-1.5 text-xs hover:bg-bg-elevated">
                <span className="font-mono text-text-primary">{a.action}</span> <span className="tabular-nums text-text-secondary">×{a._count._all}</span>
              </Link>
            ))}
            {activity.length === 0 && <span className="text-sm text-text-secondary">No recorded activity yet.</span>}
          </div>
        </div>
      )}
      <div className="card table-scroll table-scroll-sticky">
        <table className="data-table min-w-[48rem]">
          <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs text-text-secondary">{dateTime(r.createdAt)}</td>
                <td className="whitespace-nowrap text-sm">{r.actor ? r.actor.name ?? r.actor.email : <span className="text-text-secondary">system</span>}</td>
                <td className="whitespace-nowrap"><span className="font-mono text-xs text-text-primary">{r.action}</span></td>
                <td className="whitespace-nowrap font-mono text-xs text-text-secondary">{r.targetType}{r.targetId ? `:${r.targetId.slice(0, 12)}` : ""}</td>
                <td>
                  {/* The deleted account has no row anymore, so the entry is rendered from its stored details. */}
                  {r.action === "ADMIN_DELETED_USER" && r.details && typeof r.details === "object" && !Array.isArray(r.details) && (
                    <div className="mb-1 text-xs text-status-offline" data-testid="audit-deleted-user">
                      Deleted account <b>{String((r.details as Record<string, unknown>).email ?? "unknown")}</b>, {String((r.details as Record<string, unknown>).reason ?? "")}
                    </div>
                  )}
                  {r.details ? (
                    <details className="max-w-md" data-testid="audit-details">
                      <summary className="cursor-pointer break-all font-mono text-[11px] text-text-secondary">{auditDetailsPreview(r.details)}</summary>
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] text-text-secondary">{JSON.stringify(r.details, null, 2)}</pre>
                    </details>
                  ) : null}
                </td>
                <td className="font-mono text-xs text-text-secondary">{maskIp(r.ip, perms) ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-text-secondary">
        <span>Page {page} of {pages}</span>
        <div className="flex gap-2">
          {page > 1 && <Link className="btn-ghost btn-sm" href={qs(page - 1)}>← Newer</Link>}
          {page < pages && <Link className="btn-ghost btn-sm" href={qs(page + 1)}>Older →</Link>}
        </div>
      </div>
    </div>
  );
}

import { serverScope } from "@/lib/staff-scope";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { adminOr403 } from "@/lib/admin-api";
import { csvResponseHeaders, toCsv } from "@/lib/csv-export";
import { serverHeaders, serverRow } from "@/lib/export-rows";

export const dynamic = "force-dynamic";

/** ADMIN only. Every non-terminated server as CSV. */
export async function GET() {
  const { user, denied } = await adminOr403();
  if (denied) return denied;
  const { currency } = await getSettings();
  const rows = await prisma.server.findMany({
    where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, ...serverScope(user) },
    orderBy: { createdAt: "asc" },
    include: { owner: { select: { email: true } }, node: { select: { name: true } } },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(toCsv(serverHeaders(currency), rows.map(serverRow)), { headers: csvResponseHeaders(`servers-${stamp}.csv`) });
}

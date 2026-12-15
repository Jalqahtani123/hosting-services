import { prisma } from "@/lib/prisma";
import { adminOr403 } from "@/lib/admin-api";
import { csvResponseHeaders, toCsv } from "@/lib/csv-export";
import { SERVER_HEADERS, serverRow } from "@/lib/export-rows";

export const dynamic = "force-dynamic";

/** ADMIN only. Every non-terminated server as CSV. */
export async function GET() {
  const { denied } = await adminOr403();
  if (denied) return denied;
  const rows = await prisma.server.findMany({
    where: { status: { not: "TERMINATED" } },
    orderBy: { createdAt: "asc" },
    include: { owner: { select: { email: true } }, node: { select: { name: true } } },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(toCsv(SERVER_HEADERS, rows.map(serverRow)), { headers: csvResponseHeaders(`servers-${stamp}.csv`) });
}

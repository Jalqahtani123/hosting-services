import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { adminOr403 } from "@/lib/admin-api";
import { csvResponseHeaders, toCsv } from "@/lib/csv-export";
import { parseDateParam, txHeaders, txRow } from "@/lib/export-rows";

export const dynamic = "force-dynamic";

/** ADMIN only. Wallet ledger as CSV. `?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive, UTC) are optional. */
export async function GET(req: Request) {
  const { denied } = await adminOr403();
  if (denied) return denied;
  const url = new URL(req.url);
  const from = parseDateParam(url.searchParams.get("from"));
  const to = parseDateParam(url.searchParams.get("to"), true);
  const { currency } = await getSettings();
  const rows = await prisma.walletTransaction.findMany({
    where: { ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
    orderBy: { createdAt: "asc" },
    take: 100_000,
    include: { user: { select: { email: true } }, server: { select: { name: true } } },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(toCsv(txHeaders(currency), rows.map(txRow)), { headers: csvResponseHeaders(`transactions-${stamp}.csv`) });
}

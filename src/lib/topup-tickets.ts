import "server-only";
import { prisma } from "./prisma";
import { topupTicketSubject } from "./topup-request";

/** `DP-XXXX` -> id of the customer's BILLING website ticket for that request (the oldest one if there are several). */
export async function topupTicketIds(userId: string, codes: string[]): Promise<Record<string, number>> {
  if (codes.length === 0) return {};
  const bySubject = new Map(codes.map((c) => [topupTicketSubject(c), c]));
  const rows = await prisma.ticket.findMany({ where: { userId, category: "BILLING", subject: { in: [...bySubject.keys()] } }, orderBy: { createdAt: "asc" }, select: { id: true, subject: true } });
  const out: Record<string, number> = {};
  for (const r of rows) {
    const code = bySubject.get(r.subject);
    if (code && out[code] === undefined) out[code] = r.id;
  }
  return out;
}

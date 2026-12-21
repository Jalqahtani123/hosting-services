import "server-only";
import { prisma } from "./prisma";

export type SavedRecipient = { id: string; email: string; name: string | null; lastUsedAt: string };

/** The customer's saved transfer recipients, most recently used first. Only the owner ever reads these. */
export async function listSavedRecipients(ownerId: string): Promise<SavedRecipient[]> {
  const rows = await prisma.walletRecipient.findMany({
    where: { ownerId },
    orderBy: { lastUsedAt: "desc" },
    take: 50,
    include: { recipient: { select: { email: true, name: true } } },
  });
  return rows.map((r) => ({ id: r.id, email: r.recipient.email, name: r.recipient.name, lastUsedAt: r.lastUsedAt.toISOString() }));
}

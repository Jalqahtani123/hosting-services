import "server-only";
import { prisma } from "./prisma";
import { terminateServer } from "./servers";
import { DEMO_EMAILS, DEMO_NODE_NAMES, DEMO_PROMO_CODES } from "./demo-data";

export type DemoDataReport = {
  users: number;
  servers: number;
  tickets: number;
  transactions: number;
  nodes: number;
  promoCodes: number;
};

/**
 * What counts as demo data: accounts with the old demo emails (never the root ADMIN) and everything
 * they own; demo nodes with no servers; demo promo codes nobody outside the demo accounts redeemed.
 * Real customers, their servers, tickets and wallet deposits are never matched.
 */
async function demoScope() {
  const users = await prisma.user.findMany({ where: { email: { in: [...DEMO_EMAILS] }, role: { not: "ADMIN" } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  const servers = await prisma.server.findMany({ where: { ownerId: { in: userIds } }, select: { id: true, status: true } });
  const nodes = await prisma.node.findMany({ where: { name: { in: [...DEMO_NODE_NAMES] }, servers: { none: {} } }, select: { id: true } });
  const promos = await prisma.promoCode.findMany({
    where: { code: { in: [...DEMO_PROMO_CODES] }, redemptions: { none: { userId: { notIn: userIds } } } },
    select: { id: true },
  });
  return { userIds, servers, nodes, promos };
}

export async function previewDemoData(): Promise<DemoDataReport> {
  const s = await demoScope();
  const [tickets, transactions] = await Promise.all([
    prisma.ticket.count({ where: { userId: { in: s.userIds } } }),
    prisma.walletTransaction.count({ where: { userId: { in: s.userIds } } }),
  ]);
  return { users: s.userIds.length, servers: s.servers.length, tickets, transactions, nodes: s.nodes.length, promoCodes: s.promos.length };
}

export async function purgeDemoData(): Promise<DemoDataReport> {
  const report = await previewDemoData();
  const s = await demoScope();
  // Tear down runtimes, files and DNS of demo servers first (terminateServer is idempotent).
  for (const srv of s.servers) {
    if (srv.status !== "TERMINATED") await terminateServer(srv.id).catch((err) => console.error("[purge] terminate failed", srv.id, err));
  }
  await prisma.$transaction(async (tx) => {
    await tx.server.deleteMany({ where: { id: { in: s.servers.map((x) => x.id) } } });
    // Cascades remove the demo accounts' tickets, messages, wallet ledger, sessions and notifications.
    await tx.user.deleteMany({ where: { id: { in: s.userIds }, role: { not: "ADMIN" } } });
    await tx.node.deleteMany({ where: { id: { in: s.nodes.map((n) => n.id) }, servers: { none: {} } } });
    await tx.promoCode.deleteMany({ where: { id: { in: s.promos.map((p) => p.id) } } });
  });
  return report;
}

import type { Metadata } from "next";
import { requireStaff } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { craftyConfigured } from "@/lib/crafty";
import { CraftyMonitor } from "@/components/admin/crafty-monitor";

export const metadata: Metadata = { title: "Crafty monitor" };

/** ADMIN + STAFF only (middleware lets STAFF in; requireStaff re-checks the database role). */
export default async function CraftyPage() {
  const viewer = await requireStaff();
  const [users, nodes] = await Promise.all([
    prisma.user.findMany({ select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" }, take: 1000 }),
    prisma.node.findMany({ select: { publicIp: true }, orderBy: { sortOrder: "asc" }, take: 1 }),
  ]);
  return (
    <CraftyMonitor
      viewerId={viewer.id}
      live={craftyConfigured()}
      users={users}
      defaultIp={nodes[0]?.publicIp ?? ""}
      craftyUrl={craftyConfigured() ? (process.env.CRAFTY_URL ?? null) : null}
    />
  );
}

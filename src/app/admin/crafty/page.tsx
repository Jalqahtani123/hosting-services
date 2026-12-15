import type { Metadata } from "next";
import { requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { craftyConfigured } from "@/lib/crafty";
import { CraftyMonitor } from "@/components/admin/crafty-monitor";

export const metadata: Metadata = { title: "Crafty monitor" };
export const dynamic = "force-dynamic";

export default async function CraftyPage() {
  const { user } = await requirePermission("canViewCraftyMonitor");
  const admin = user.role === "ADMIN";
  // The customer list is only needed for the ADMIN-only "link to customer" migration tool.
  const [users, nodes] = await Promise.all([
    admin ? prisma.user.findMany({ select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" }, take: 1000 }) : Promise.resolve([]),
    prisma.node.findMany({ select: { publicIp: true }, orderBy: { sortOrder: "asc" }, take: 1 }),
  ]);
  return <CraftyMonitor viewerId={user.id} users={users} defaultIp={admin ? (nodes[0]?.publicIp ?? "") : ""} craftyUrl={admin && craftyConfigured() ? (process.env.CRAFTY_URL ?? null) : null} />;
}

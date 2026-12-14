import type { Metadata } from "next";
import { getStoreData } from "@/lib/store-data";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { OrderWizard, type OrderInitial } from "@/components/order/order-wizard";

export const metadata: Metadata = { title: "Order a server" };

function num(v: string | string[] | undefined): number | undefined {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

export default async function OrderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const [data, user, node] = await Promise.all([
    getStoreData(),
    getSessionUser(),
    prisma.node.findFirst({ where: { status: "ONLINE" }, orderBy: { sortOrder: "asc" } }),
  ]);
  const initial: OrderInitial = {
    planSlug: typeof sp.plan === "string" ? sp.plan : undefined,
    presetId: typeof sp.preset === "string" ? sp.preset : undefined,
    custom: sp.ram
      ? { ramGb: num(sp.ram), cpuCores: num(sp.cpu), storageGb: num(sp.storage), databases: Number(sp.db ?? 0) || 0, backupSlots: Number(sp.backups ?? 0) || 0 }
      : undefined,
  };
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString();
  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="mb-6 text-3xl font-black text-white">Deploy a new server</h1>
      <OrderWizard data={data} wallet={user ? user.walletBalance : null} sharedIp={node?.publicIp ?? "0.0.0.0"} initial={initial} loginHref={`/login?callbackUrl=${encodeURIComponent(`/order${qs ? `?${qs}` : ""}`)}`} />
    </div>
  );
}

import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getStoreData } from "@/lib/store-data";
import { getLocale } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { OrderWizard } from "@/components/order/order-wizard";
import { orderInitialFromQuery } from "@/lib/order-initial";

export const metadata: Metadata = { title: "Deploy new server" };
export const dynamic = "force-dynamic";

export default async function DeployPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const [data, node, initial] = await Promise.all([
    getStoreData(await getLocale()),
    prisma.node.findFirst({ where: { status: "ONLINE" }, orderBy: { sortOrder: "asc" } }),
    orderInitialFromQuery(await searchParams),
  ]);
  return (
    <div>
      <h1 className="mb-1 text-2xl font-black text-white">Add / Deploy New Server</h1>
      <p className="mb-6 text-sm text-zinc-400">
        {data.planConfig.packageMode === "SLIDER_ONLY"
          ? `Pay a flat ${data.planConfig.pricePerGbQar} ${data.settings.currency} per GB straight from your wallet, vCPU and NVMe scale automatically. Capacity updates live.`
          : data.planConfig.packageMode === "PACKAGES_ONLY"
            ? "Pick a package and pay straight from your wallet. Capacity updates live."
            : `Pick a package, or build your own at ${data.planConfig.pricePerGbQar} ${data.settings.currency} per GB. Pay straight from your wallet, capacity updates live.`}
      </p>
      <OrderWizard isAdmin={user.role === "ADMIN"} data={data} wallet={user.walletBalance} sharedIp={node?.publicIp ?? "0.0.0.0"} initial={initial} loginHref="/login" />
    </div>
  );
}

import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getStoreData } from "@/lib/store-data";
import { prisma } from "@/lib/prisma";
import { OrderWizard } from "@/components/order/order-wizard";

export const metadata: Metadata = { title: "Deploy new server" };

export default async function DeployPage() {
  const user = await requireUser();
  const [data, node] = await Promise.all([getStoreData(), prisma.node.findFirst({ where: { status: "ONLINE" }, orderBy: { sortOrder: "asc" } })]);
  return (
    <div>
      <h1 className="mb-1 text-2xl font-black text-white">Add / Deploy New Server</h1>
      <p className="mb-6 text-sm text-zinc-400">Paid instantly from your wallet. Capacity updates live.</p>
      <OrderWizard data={data} wallet={user.walletBalance} sharedIp={node?.publicIp ?? "0.0.0.0"} initial={{}} loginHref="/login" />
    </div>
  );
}

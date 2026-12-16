import type { Metadata } from "next";
import { getStoreData } from "@/lib/store-data";
import { getSessionUser } from "@/lib/session";
import { getLocale, t } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { OrderWizard } from "@/components/order/order-wizard";
import { orderInitialFromQuery, queryString } from "@/lib/order-initial";

export const metadata: Metadata = { title: "Order a server" };
export const dynamic = "force-dynamic";

export default async function OrderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const lang = await getLocale();
  const [data, user, node, initial] = await Promise.all([
    getStoreData(lang),
    getSessionUser(),
    prisma.node.findFirst({ where: { status: "ONLINE" }, orderBy: { sortOrder: "asc" } }),
    orderInitialFromQuery(sp),
  ]);
  const qs = queryString(sp);
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="mb-6 text-3xl font-black text-white">{t(lang, "order.title")}</h1>
      <OrderWizard isAdmin={user?.role === "ADMIN"} data={data} wallet={user ? user.walletBalance : null} sharedIp={node?.publicIp ?? "0.0.0.0"} initial={initial} loginHref={`/login?callbackUrl=${encodeURIComponent(`/order${qs ? `?${qs}` : ""}`)}`} />
    </div>
  );
}

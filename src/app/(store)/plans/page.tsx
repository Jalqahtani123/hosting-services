import type { Metadata } from "next";
import Link from "next/link";
import { getStoreData } from "@/lib/store-data";
import { getSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { OrderWizard } from "@/components/order/order-wizard";
import { PlanComparison } from "@/components/storefront/plan-comparison";
import { orderInitialFromQuery, queryString } from "@/lib/order-initial";
import { packagesEnabled } from "@/lib/packages";

export const metadata: Metadata = { title: "Plans" };
export const dynamic = "force-dynamic";

export default async function PlansPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const lang = await getLocale();
  const [data, user, node, initial] = await Promise.all([
    getStoreData(lang),
    getSessionUser(),
    prisma.node.findFirst({ where: { status: "ONLINE" }, orderBy: { sortOrder: "asc" } }),
    orderInitialFromQuery(sp),
  ]);
  const qs = queryString(sp);
  const hasPlans = packagesEnabled(data.planConfig.packageMode) && data.packages.length > 0;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="mb-6 text-3xl font-black text-white">Plans</h1>
      {hasPlans ? (
        <div className="space-y-10">
          {data.packages.length > 1 && <PlanComparison packages={data.packages} currency={data.settings.currency} />}
          <OrderWizard
            view="plans"
            data={data}
            wallet={user ? user.walletBalance : null}
            sharedIp={node?.publicIp ?? "0.0.0.0"}
            initial={initial}
            loginHref={`/login?callbackUrl=${encodeURIComponent(`/plans${qs ? `?${qs}` : ""}`)}`}
          />
        </div>
      ) : (
        <div className="card card-pad text-center" data-testid="no-plans">
          <p className="text-zinc-300">There are no fixed plans right now. You can still pick exactly what you need.</p>
          <Link href="/configure" className="btn-primary mt-4 inline-flex">Build a custom server</Link>
        </div>
      )}
      {hasPlans && (
        <p className="mt-8 text-center text-sm text-zinc-400" data-testid="plans-custom-link">
          Need something different? <Link href="/configure" className="font-semibold text-brand hover:underline">Build a custom server</Link>
        </p>
      )}
    </div>
  );
}

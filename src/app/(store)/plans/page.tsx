import type { Metadata } from "next";
import Link from "next/link";
import { getStoreData } from "@/lib/store-data";
import { getSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { clientPortPool } from "@/lib/ports";
import { OrderWizard } from "@/components/order/order-wizard";
import { ModeSwitch } from "@/components/order/mode-switch";
import { orderInitialFromQuery, queryString } from "@/lib/order-initial";
import { packagesEnabled, sliderEnabled } from "@/lib/packages";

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
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="display text-2xl sm:text-3xl">Deploy your server</h1>
      <p className="mb-5 mt-1 text-sm text-zinc-400">Pick a ready-made package, name it and go live.</p>
      <ModeSwitch active="plans" lang={lang} showPlans={hasPlans} showCustom={sliderEnabled(data.planConfig.packageMode)} />
      {hasPlans ? (
        <OrderWizard
          view="plans"
          data={data}
          wallet={user ? user.walletBalance : null}
          sharedIp={node?.publicIp ?? "0.0.0.0"}
          portPool={clientPortPool()}
          initial={initial}
          loginHref={`/login?callbackUrl=${encodeURIComponent(`/plans${qs ? `?${qs}` : ""}`)}`}
        />
      ) : (
        <div className="card card-pad text-center" data-testid="no-plans">
          <p className="text-zinc-300">There are no fixed plans right now. You can still pick exactly what you need.</p>
          <Link href="/configure" className="btn-primary mt-4 inline-flex min-h-11">Build a custom server</Link>
        </div>
      )}
      {hasPlans && (
        <p className="mt-8 text-center text-sm text-zinc-400" data-testid="plans-custom-link">
          Need something different? <Link href="/configure" className="font-semibold text-white underline underline-offset-2 hover:text-zinc-300">Build a custom server</Link>
        </p>
      )}
    </div>
  );
}

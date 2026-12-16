import type { Metadata } from "next";
import Link from "next/link";
import { getStoreData } from "@/lib/store-data";
import { getSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { OrderWizard } from "@/components/order/order-wizard";
import { orderInitialFromQuery, queryString } from "@/lib/order-initial";
import { sliderEnabled, packagesEnabled } from "@/lib/packages";

export const metadata: Metadata = { title: "Custom server" };
export const dynamic = "force-dynamic";

export default async function ConfigurePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const lang = await getLocale();
  const [data, user, node, initial] = await Promise.all([
    getStoreData(lang),
    getSessionUser(),
    prisma.node.findFirst({ where: { status: "ONLINE" }, orderBy: { sortOrder: "asc" } }),
    orderInitialFromQuery(sp),
  ]);
  const qs = queryString(sp);
  const custom = sliderEnabled(data.planConfig.packageMode);
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-black text-white">Custom server</h1>
      <p className="mb-6 mt-1 text-sm text-zinc-400">
        Pick your RAM, we size the rest. {packagesEnabled(data.planConfig.packageMode) && data.packages.length > 0 && <>Prefer a ready-made bundle? <Link href="/plans" className="text-brand hover:underline">See the plans</Link>.</>}
      </p>
      {custom ? (
        <OrderWizard
          view="custom"
          isAdmin={user?.role === "ADMIN"}
          data={data}
          wallet={user ? user.walletBalance : null}
          sharedIp={node?.publicIp ?? "0.0.0.0"}
          initial={initial}
          loginHref={`/login?callbackUrl=${encodeURIComponent(`/configure${qs ? `?${qs}` : ""}`)}`}
        />
      ) : (
        <div className="card card-pad text-center" data-testid="no-custom">
          <p className="text-zinc-300">Custom sizes are switched off. Pick one of our plans instead.</p>
          <Link href="/plans" className="btn-primary mt-4 inline-flex">View plans</Link>
        </div>
      )}
    </div>
  );
}

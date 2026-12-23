import type { Metadata } from "next";
import Link from "next/link";
import { getStoreData } from "@/lib/store-data";
import { getSessionUser } from "@/lib/session";
import { getLocale, t } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { clientPortPool } from "@/lib/ports";
import { OrderWizard } from "@/components/order/order-wizard";
import { orderInitialFromQuery, queryString } from "@/lib/order-initial";
import { packagesEnabled, sliderEnabled } from "@/lib/packages";
import { ModeSwitch } from "@/components/order/mode-switch";
import { pageMetadata, siteDescription } from "@/lib/seo";
import { getSettings } from "@/lib/settings";
import { effectiveLimits } from "@/lib/limits";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return pageMetadata({ title: t(await getLocale(), "cfg.page.title"), description: siteDescription(s.brandName), siteName: s.brandName });
}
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
  // The customer's own cap (per-user override, else the global one): what the server enforces. Anonymous visitors keep the global value.
  const walletCap = user ? effectiveLimits(user, await getSettings()).maxWalletCap : undefined;
  const custom = sliderEnabled(data.planConfig.packageMode);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="display text-2xl sm:text-3xl">{t(lang, "order.deploy")}</h1>
      <p className="mb-5 mt-1 text-sm text-text-secondary">{t(lang, "order.subCustom")}</p>
      <ModeSwitch active="custom" lang={lang} showPlans={packagesEnabled(data.planConfig.packageMode) && data.packages.length > 0} showCustom={custom} />
      {custom ? (
        <OrderWizard
          view="custom"
          isAdmin={user?.role === "ADMIN"}
          data={data}
          wallet={user ? user.walletBalance : null}
          walletCap={walletCap}
          sharedIp={node?.publicIp ?? "0.0.0.0"}
          portPool={clientPortPool()}
          initial={initial}
          loginHref={`/login?callbackUrl=${encodeURIComponent(`/configure${qs ? `?${qs}` : ""}`)}`}
        />
      ) : (
        <div className="card card-pad text-center" data-testid="no-custom">
          <p className="text-text-secondary">{t(lang, "order.customOff")}</p>
          <Link href="/plans" className="btn-primary mt-4 inline-flex min-h-11">{t(lang, "order.viewPlans")}</Link>
        </div>
      )}
    </div>
  );
}

import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { MIN_ONLINE_PAYMENT } from "@/lib/gateways";
import { LegalBody } from "@/components/legal-body";
import { pageMetadata, siteDescription } from "@/lib/seo";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const [s, lang] = await Promise.all([getSettings(), getLocale()]);
  return pageMetadata({ title: t(lang, "legal.refunds.title"), description: siteDescription(s.brandName), siteName: s.brandName });
}
export const dynamic = "force-dynamic";

export default async function RefundsPage() {
  const [s, lang] = await Promise.all([getSettings(), getLocale()]);
  const min = formatMoney(Math.max(s.minTopUp, MIN_ONLINE_PAYMENT), s.currency);
  return <LegalBody page="refunds" lang={lang} name={s.brandName} currency={s.currency} min={min} />;
}

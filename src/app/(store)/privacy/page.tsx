import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { LegalBody } from "@/components/legal-body";
import { pageMetadata, siteDescription } from "@/lib/seo";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const [s, lang] = await Promise.all([getSettings(), getLocale()]);
  return pageMetadata({ title: t(lang, "legal.privacy.title"), description: siteDescription(s.brandName), siteName: s.brandName });
}
export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const [s, lang] = await Promise.all([getSettings(), getLocale()]);
  return <LegalBody page="privacy" lang={lang} name={s.brandName} currency={s.currency} discordUrl={s.discordInviteUrl} />;
}

import type { Metadata } from "next";
import { VerifyTwoFactorForm } from "@/components/auth-forms";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "auth.verify.title") };
}

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl } = await searchParams;
  const lang = await getLocale();
  const cb = callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">{t(lang, "auth.verify.h1")}</h1>
      <p className="mb-6 text-sm text-text-secondary">{t(lang, "auth.verify.sub")}</p>
      <VerifyTwoFactorForm callbackUrl={cb} />
    </>
  );
}

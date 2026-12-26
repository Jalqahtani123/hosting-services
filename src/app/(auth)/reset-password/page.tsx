import Link from "next/link";
import type { Metadata } from "next";
import { ResetForm } from "@/components/auth-forms";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "auth.reset.title") };
}

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const lang = await getLocale();
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">{t(lang, "auth.reset.title")}</h1>
      {token ? (
        <div className="mt-6">
          <ResetForm token={token} />
        </div>
      ) : (
        <p className="mt-4 text-sm text-text-secondary">
          {t(lang, "auth.reset.missing")} <Link href="/forgot-password" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary">{t(lang, "auth.reset.request")}</Link>.
        </p>
      )}
    </>
  );
}

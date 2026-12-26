import Link from "next/link";
import type { Metadata } from "next";
import { ForgotForm } from "@/components/auth-forms";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "auth.forgot.title") };
}

export default async function ForgotPage() {
  const lang = await getLocale();
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">{t(lang, "auth.forgot.h1")}</h1>
      <p className="mb-6 text-sm text-text-secondary">{t(lang, "auth.forgot.sub")}</p>
      <ForgotForm />
      <p className="mt-6 text-center text-sm text-text-secondary">
        <Link href="/login" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "auth.forgot.back")}</Link>
      </p>
    </>
  );
}

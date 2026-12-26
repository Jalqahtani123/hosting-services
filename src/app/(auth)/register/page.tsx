import Link from "next/link";
import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-forms";
import { OAuthButtons } from "@/components/oauth-buttons";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "auth.register.title") };
}

export default async function RegisterPage() {
  const lang = await getLocale();
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">{t(lang, "auth.register.h1")}</h1>
      <p className="mb-6 text-sm text-text-secondary">{t(lang, "auth.register.sub")}</p>
      <OAuthButtons callbackUrl="/dashboard" />
      <RegisterForm />
      <p className="mt-6 text-center text-sm text-text-secondary">
        {t(lang, "auth.register.have")} <Link href="/login" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "auth.signIn")}</Link>
      </p>
    </>
  );
}

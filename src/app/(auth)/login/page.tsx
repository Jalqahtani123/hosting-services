import Link from "next/link";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";
import { OAuthButtons } from "@/components/oauth-buttons";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "auth.login.title") };
}

const ERROR_CODES = ["suspended", "revoked", "OAuthAccountNotLinked", "AdminLinkBlocked", "AccessDenied", "Configuration"];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string }> }) {
  const { callbackUrl, error } = await searchParams;
  const lang = await getLocale();
  const cb = callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">{t(lang, "auth.login.h1")}</h1>
      <p className="mb-6 text-sm text-text-secondary">{t(lang, "auth.login.sub")}</p>
      {error && <p role="alert" className="mb-4 rounded-lg border border-status-offline/25 bg-status-offline/10 px-3 py-2 text-sm text-status-offline">{t(lang, ERROR_CODES.includes(error) ? `auth.login.err.${error}` : "auth.login.err.default")}</p>}
      <OAuthButtons callbackUrl={cb} />
      <LoginForm callbackUrl={cb} />
      <p className="mt-6 text-center text-sm text-text-secondary">
        {t(lang, "auth.login.newHere")} <Link href="/register" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "auth.login.create")}</Link>
      </p>
    </>
  );
}

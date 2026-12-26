import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "dash.nf.title") };
}

export default async function NotFound() {
  const lang = await getLocale();
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang} className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <h1 className="text-7xl font-semibold tabular-nums text-accent-fg" dir="ltr">404</h1>
      <p className="text-text-secondary">{t(lang, "dash.nf.body")}</p>
      <Link href="/" className="btn-sand coarse:min-h-11">{t(lang, "dash.nf.back")}</Link>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "dash.nf.title") };
}

/** Rendered inside the app shell's main landmark, so it must not add a second one. */
export default async function NotFound() {
  const lang = await getLocale();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-7xl font-semibold text-status-pending">404</h1>
      <p className="text-text-secondary">{t(lang, "dash.nf.body")}</p>
      <Link href="/" className="btn-sand">{t(lang, "dash.nf.back")}</Link>
    </div>
  );
}

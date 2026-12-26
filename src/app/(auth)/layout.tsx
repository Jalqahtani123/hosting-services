import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";
import { getLocale, t } from "@/lib/i18n";
import { Brand } from "@/components/brand";
import { SkipLink } from "@/components/skip-link";
import { I18nProvider } from "@/components/i18n-provider";
import { LangSwitch } from "@/components/storefront/lang-switch";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const [s, lang] = await Promise.all([getSettings(), getLocale()]);
  // The sign-in pages follow the visitor's language cookie, the same EN | عربي switch as the dashboard and the storefront.
  return (
    <I18nProvider lang={lang}>
      <SkipLink label={t(lang, "nav.skip")} />
      <main id="main" tabIndex={-1} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang} className="relative flex min-h-screen items-center justify-center px-4 pb-10 pt-16 focus:outline-none!" data-storefront>
        <div className="absolute end-3 top-3">
          <LangSwitch lang={lang} variant="app" />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-5 flex justify-center">
            <Brand name={s.brandName} logoUrl={s.logoUrl} />
          </div>
          <div className="card p-6 sm:p-7">{children}</div>
        </div>
      </main>
    </I18nProvider>
  );
}

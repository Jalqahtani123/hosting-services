import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";
import { Brand } from "@/components/brand";
import { SkipLink } from "@/components/skip-link";
import { I18nProvider } from "@/components/i18n-provider";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const s = await getSettings();
  // The sign-in pages are English-only: they keep their own direction whatever the visitor's language cookie says.
  return (
    <I18nProvider lang="en">
      <SkipLink />
      <main id="main" tabIndex={-1} dir="ltr" lang="en" data-lang="en" className="flex min-h-screen items-center justify-center px-4 py-10 focus:outline-none!" data-storefront>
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

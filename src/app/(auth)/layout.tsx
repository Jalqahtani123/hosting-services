import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";
import { Brand } from "@/components/brand";
import { SkipLink } from "@/components/skip-link";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const s = await getSettings();
  return (
    <>
      <SkipLink />
      <main id="main" tabIndex={-1} className="flex min-h-screen items-center justify-center px-4 py-10 focus:outline-none!" data-storefront>
        <div className="w-full max-w-sm">
          <div className="mb-5 flex justify-center">
            <Brand name={s.brandName} logoUrl={s.logoUrl} />
          </div>
          <div className="card p-6 sm:p-7">{children}</div>
        </div>
      </main>
    </>
  );
}

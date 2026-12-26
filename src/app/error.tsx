"use client";

import { useT } from "@/components/i18n-provider";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t, lang, dir } = useT();
  return (
    <div dir={dir} lang={lang} data-lang={lang} className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center" data-storefront>
      <div role="alert" className="text-2xl font-semibold text-text-primary">{t("auth.error.title")}</div>
      <p className="max-w-md text-sm text-text-secondary">{error.digest ? t("auth.error.ref", { ref: error.digest }) : t("auth.error.body")}</p>
      <button className="btn-sand coarse:min-h-11" onClick={reset}>{t("auth.error.retry")}</button>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { translate, type Lang } from "@/lib/i18n-dict";
import { langFromCookie } from "@/lib/cookie-lang";

/** Last resort for crashes in the root layout itself: it replaces <html>, so it cannot depend on any provider or stylesheet class. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [lang, setLang] = useState<Lang>("en"); // "en" on the server and first paint, so hydration matches
  useEffect(() => setLang(langFromCookie(document.cookie)), []);
  const t = (key: string, vars?: Record<string, string>) => translate(lang, key, vars);
  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <body style={{ margin: 0, background: "#0b0b10", color: "#f4f4f5", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center" }}>
          <h1 role="alert" style={{ fontSize: 24, margin: 0 }}>{t("auth.error.title")}</h1>
          {error.digest && <p style={{ maxWidth: 420, fontSize: 14, margin: 0, opacity: 0.75 }}>{t("auth.error.ref", { ref: error.digest })}</p>}
          <button onClick={reset} style={{ minHeight: 44, padding: "0 20px", borderRadius: 8, border: "1px solid #52525b", background: "transparent", color: "inherit", fontSize: 14, cursor: "pointer" }}>{t("auth.error.retry")}</button>
        </main>
      </body>
    </html>
  );
}

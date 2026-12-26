import type { Lang } from "./i18n-dict";

/** Language from a raw `document.cookie` string (client-side; used where no provider or server cookie access exists). */
export function langFromCookie(cookie: string): Lang {
  return /(?:^|; )lang=ar(?:;|$)/.test(cookie) ? "ar" : "en";
}

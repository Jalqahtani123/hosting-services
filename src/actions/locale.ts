"use server";

import { cookies } from "next/headers";

/** Stores the storefront language in the `lang` cookie read by getLocale(). Anything other than exactly "en" or "ar" is ignored. Next re-renders the current route in the same round trip after an action that sets a cookie. */
export async function setLocale(lang: string): Promise<void> {
  if (lang !== "en" && lang !== "ar") return;
  (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

import "server-only";
import { cookies } from "next/headers";
import { translate, type Lang } from "./i18n-dict";

export type { Lang } from "./i18n-dict";

/** Visitor language from the `lang` cookie (set by the EN | عربي switcher). */
export async function getLocale(): Promise<Lang> {
  try {
    return (await cookies()).get("lang")?.value === "ar" ? "ar" : "en";
  } catch {
    return "en";
  }
}

export const t = translate;

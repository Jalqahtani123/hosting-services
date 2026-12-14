import "server-only";
import type { SiteSettings } from "@prisma/client";
import { prisma } from "./prisma";
import type { Lang } from "./i18n-dict";

/** What the storefront promo bar should show right now, or null when it is off or its code is used up / expired. */
export async function promoBarState(s: SiteSettings, lang: Lang): Promise<{ text: string; code: string | null; left: number | null } | null> {
  if (!s.promoBarEnabled) return null;
  const text = (lang === "ar" && s.promoBarTextAr?.trim() ? s.promoBarTextAr : s.promoBarText)?.trim();
  if (!text) return null;
  if (!s.promoBarCode) return { text, code: null, left: null };
  const promo = await prisma.promoCode.findUnique({ where: { code: s.promoBarCode.toUpperCase() } });
  if (!promo || !promo.active || (promo.expiresAt && promo.expiresAt < new Date())) return null;
  const left = promo.maxUses !== null ? promo.maxUses - promo.uses : null;
  if (left !== null && left <= 0) return null;
  return { text, code: promo.code, left };
}

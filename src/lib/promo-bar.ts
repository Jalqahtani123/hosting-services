import "server-only";
import type { SiteSettings } from "@prisma/client";
import { prisma } from "./prisma";
import type { Lang } from "./i18n-dict";
import { campaignText, isPromoLive, pickBarCampaign } from "./promo-queue";

export type PromoBarState = { text: string; code: string | null; left: number | null; expiresAt: string | null };

/**
 * What the storefront promo bar should show right now, or null when it is off or nothing is live.
 * Campaign queue: when promo codes have barQueueOrder set, the first live code (not expired, uses left) wins and uses its own
 * barTextEn/barTextAr (falling back to the settings text). When the queue is empty the legacy settings text/code (existing installs) is used as a fallback; the on/off switch lives in Admin → Promos & growth.
 */
export async function promoBarState(s: SiteSettings, lang: Lang): Promise<PromoBarState | null> {
  if (!s.promoBarEnabled) return null;
  const now = new Date();
  const queued = await prisma.promoCode.findMany({ where: { barQueueOrder: { not: null }, active: true } });
  const pick = pickBarCampaign(queued, now);
  if (pick) {
    const text = campaignText(pick, lang, s.promoBarText, s.promoBarTextAr);
    if (text) return { text, code: pick.code, left: pick.maxUses !== null ? pick.maxUses - pick.uses : null, expiresAt: pick.expiresAt?.toISOString() ?? null };
  }
  const text = (lang === "ar" && s.promoBarTextAr?.trim() ? s.promoBarTextAr : s.promoBarText)?.trim();
  if (!text) return null;
  if (!s.promoBarCode) return { text, code: null, left: null, expiresAt: null };
  const promo = await prisma.promoCode.findUnique({ where: { code: s.promoBarCode.toUpperCase() } });
  if (!promo || !isPromoLive(promo, now)) return null;
  return { text, code: promo.code, left: promo.maxUses !== null ? promo.maxUses - promo.uses : null, expiresAt: promo.expiresAt?.toISOString() ?? null };
}

import "server-only";
import { dedupePackages } from "./packages";
import { isDemoActive } from "./sandbox-mode";
import { prisma } from "./prisma";
import { getSettings, toPublicSettings } from "./settings";
import { getCapacity } from "./capacity";
import type { StoreData, StoreSettings } from "./store-types";
import { availableGateways } from "./gateways";
import type { Lang } from "./i18n-dict";
import { getPackages, getPlanConfig } from "./plan-config-server";

/** Visible network showcase modes in display order (customer-safe fields only). */
export async function getNetworkModes(): Promise<StoreData["network"]> {
  const rows = await prisma.networkShowcaseServer.findMany({ where: { isVisible: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }).catch(() => []);
  return rows.map((m) => ({
    id: m.id,
    slug: m.slug,
    nameEn: m.nameEn,
    nameAr: m.nameAr,
    categoryBadgeEn: m.categoryBadgeEn,
    categoryBadgeAr: m.categoryBadgeAr,
    descriptionEn: m.descriptionEn,
    descriptionAr: m.descriptionAr,
    accentColor: m.accentColor,
    iconName: m.iconName,
    connectAddress: m.connectAddress,
    supportedVersions: m.supportedVersions,
    onlinePlayers: m.cachedOnlinePlayers,
    maxPlayers: m.cachedMaxPlayers,
    online: m.cachedOnline,
    isFeatured: m.isFeatured,
  }));
}

export function toStoreSettings(s: Awaited<ReturnType<typeof getSettings>>): StoreSettings {
  const p = toPublicSettings(s);
  return {
    brandName: p.brandName,
    logoUrl: p.logoUrl,
    faviconUrl: p.faviconUrl,
    primaryColor: p.primaryColor,
    accentColor: p.accentColor,
    currency: p.currency,
    domainSuffix: p.domainSuffix,
    discordInviteUrl: p.discordInviteUrl,
    minTopUp: p.minTopUp,
    maxOrderAmount: p.maxOrderAmount,
    maxWalletCap: p.maxWalletCap,
    gateways: availableGateways(process.env),
    sandbox: isDemoActive(process.env, s.demoDisabled),
    homepageSections: p.homepageSections,
    homepageSectionsAr: s.homepageSectionsAr && typeof s.homepageSectionsAr === "object" && !Array.isArray(s.homepageSectionsAr) ? (s.homepageSectionsAr as Record<string, Record<string, unknown>>) : {},
  };
}

export async function getStoreData(lang: Lang = "en"): Promise<StoreData> {
  const [settings, presets, cap, network, planConfig] = await Promise.all([
    getSettings(),
    prisma.serverPreset.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    getCapacity(),
    getNetworkModes(),
    getPlanConfig(),
  ]);
  const packages = planConfig.packageMode === "SLIDER_ONLY" ? [] : dedupePackages(await getPackages().catch(() => []));
  return {
    settings: toStoreSettings(settings),
    presets: presets.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      icon: p.icon,
      edition: p.edition,
      software: p.software,
      version: p.version,
      recommendedRamGb: p.recommendedRamGb,
      itemCount: Array.isArray(p.items) ? p.items.length : 0,
    })),
    lang,
    network,
    planConfig,
    packages,
    capacity: {
      maxSlots: cap.global.maxSlots,
      maxRamGb: cap.global.maxRamGb,
      remainingSlots: cap.remainingSlots,
      remainingRamGb: cap.remainingRamGb,
      outOfStock: cap.outOfStock,
      spotsMax: cap.spots.max,
      spotsUsed: cap.spots.used,
      spotsRemaining: cap.spots.remaining,
    },
  };
}

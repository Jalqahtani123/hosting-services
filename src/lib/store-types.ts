import type { HomepageSection } from "./sections";
import type { PlanConfig } from "./plan-config";
import type { StorePackage } from "./packages";
import type { GatewayId } from "./gateways";

/** Serializable shapes passed from server components to client storefront / checkout components. */

export type StoreSettings = {
  brandName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  accentColor: string;
  currency: string;
  domainSuffix: string;
  discordInviteUrl: string | null;
  minTopUp: number;
  maxOrderAmount: number | null;
  maxWalletCap: number | null;
  gateways: GatewayId[];
  /** Demo / sandbox mode: show the "no real money" badge in the Add funds modal */
  sandbox?: boolean;
  homepageSections: HomepageSection[];
  /** Arabic overrides per section id (page builder → عربي) */
  homepageSectionsAr: Record<string, Record<string, unknown>>;
};

export type StorePreset = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string;
  edition: "JAVA" | "BEDROCK";
  software: string;
  version: string;
  recommendedRamGb: number;
  itemCount: number;
};

export type StoreCapacity = {
  maxSlots: number;
  maxRamGb: number;
  remainingSlots: number;
  remainingRamGb: number;
  outOfStock: boolean;
  /** Customer hosting spots (the strict sellable limit) */
  spotsMax: number;
  spotsUsed: number;
  spotsRemaining: number;
};

/** Public (customer-safe) view of a network showcase mode — never includes Crafty ids or ping hosts. */
export type StoreNetworkMode = {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  categoryBadgeEn: string;
  categoryBadgeAr: string;
  descriptionEn: string;
  descriptionAr: string;
  accentColor: string;
  iconName: string;
  connectAddress: string;
  supportedVersions: string;
  onlinePlayers: number;
  maxPlayers: number;
  online: boolean;
  isFeatured: boolean;
};

/** Customer-safe facts about the primary online node: region label only, plus measured uptime when enough days exist. */
export type StoreHosting = {
  region: string | null;
  uptime: { pct: number; days: number } | null;
};

export type StoreData = {
  settings: StoreSettings;
  presets: StorePreset[];
  capacity: StoreCapacity;
  /** Visible network modes ordered by sortOrder */
  network: StoreNetworkMode[];
  planConfig: PlanConfig;
  /** Visible packages (empty unless the package mode shows them) */
  packages: StorePackage[];
  /** Primary ONLINE node (absent when none is online) */
  hosting?: StoreHosting | null;
  lang?: import("./i18n-dict").Lang;
};

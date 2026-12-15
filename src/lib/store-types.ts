import type { HomepageSection } from "./sections";
import type { PlanConfig } from "./plan-config";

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
  topUpInstructions: string;
  minTopUp: number;
  priceRamGb: number;
  priceCpuCore: number;
  priceStorage10Gb: number;
  priceDatabase: number;
  priceBackupSlot: number;
  maxCpuCores: number;
  maxStorageGb: number;
  maxDatabases: number;
  maxBackupSlots: number;
  maxOrderAmount: number | null;
  maxWalletCap: number | null;
  stripeEnabled: boolean;
  homepageSections: HomepageSection[];
  /** Arabic overrides per section id (page builder → عربي) */
  homepageSectionsAr: Record<string, Record<string, unknown>>;
};

export type StorePlan = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  badge: string | null;
  price: number;
  ramGb: number;
  cpuCores: number;
  storageGb: number;
  databases: number;
  backupSlots: number;
  features: string[];
  highlight: boolean;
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

export type StoreAddon = { id: string; slug: string; kind: string; name: string; description: string | null; price: number };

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

export type StoreData = {
  settings: StoreSettings;
  plans: StorePlan[];
  presets: StorePreset[];
  addons: StoreAddon[];
  capacity: StoreCapacity;
  /** Visible network modes ordered by sortOrder */
  network: StoreNetworkMode[];
  planConfig: PlanConfig;
  lang?: import("./i18n-dict").Lang;
};

/** Pure validation + defaults for network showcase modes (shared by the admin UI and server actions). */
import { z } from "zod";

export const NETWORK_ICON_LIST = ["Network", "Castle", "Swords", "Box", "Heart", "Sword", "Shield", "Crown", "Trophy", "Flame", "Gem", "Mountain", "Pickaxe", "Skull", "Sparkles", "Target", "Zap", "Globe", "Bed", "Users"] as const;

export const ACCENT_SWATCHES = ["#10b981", "#22d3ee", "#3b82f6", "#d9a441", "#ec4899", "#ef4444", "#f97316", "#eab308", "#84cc16", "#a1a1aa"];

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const slugProblem = (slug: string): string | null =>
  slug.length < 2 || slug.length > 32 ? "Slug must be 2–32 characters" : !SLUG_RE.test(slug) ? "Use lowercase letters, numbers and dashes only" : null;

export const PING_SOURCES = ["CRAFTY", "PING", "MANUAL"] as const;
export type PingSource = (typeof PING_SOURCES)[number];

const text = (max: number, label: string) => z.string().trim().min(1, `${label} is required`).max(max);

export const networkModeSchema = z
  .object({
    slug: z.string().trim().toLowerCase(),
    nameEn: text(40, "English name"),
    nameAr: text(40, "Arabic name"),
    categoryBadgeEn: text(24, "English badge"),
    categoryBadgeAr: text(24, "Arabic badge"),
    descriptionEn: text(240, "English description"),
    descriptionAr: text(240, "Arabic description"),
    accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Accent must be a #rrggbb color"),
    iconName: z.enum(NETWORK_ICON_LIST),
    connectAddress: z.string().trim().min(3, "Connect address is required").max(100).regex(/^[A-Za-z0-9.\-:_]+$/, "Connect address has invalid characters"),
    supportedVersions: text(40, "Supported versions"),
    pingSource: z.enum(PING_SOURCES),
    craftyServerId: z.string().trim().max(100).nullable().optional(),
    pingHost: z.string().trim().max(255).regex(/^[A-Za-z0-9.\-_]*$/, "Ping host has invalid characters").nullable().optional(),
    pingPort: z.number().int().min(1).max(65535).nullable().optional(),
    manualOnline: z.number().int().min(0).max(100000).default(0),
    manualMax: z.number().int().min(0).max(100000).default(100),
    manualIsOnline: z.boolean().default(true),
    isFeatured: z.boolean().default(false),
    isVisible: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const p = slugProblem(v.slug);
    if (p) ctx.addIssue({ code: "custom", path: ["slug"], message: p });
    if (v.pingSource === "CRAFTY" && !v.craftyServerId) ctx.addIssue({ code: "custom", path: ["craftyServerId"], message: "Choose the Crafty server to link" });
    if (v.pingSource === "PING" && (!v.pingHost || !v.pingPort)) ctx.addIssue({ code: "custom", path: ["pingHost"], message: "Ping host and port are required" });
    if (v.pingSource === "MANUAL" && v.manualOnline > v.manualMax) ctx.addIssue({ code: "custom", path: ["manualOnline"], message: "Online players can't exceed max players" });
  });

export type NetworkModeInput = z.input<typeof networkModeSchema>;

/** Row shape passed to the admin client. */
export type AdminNetworkMode = {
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
  pingSource: string;
  craftyServerId: string | null;
  pingHost: string | null;
  pingPort: number | null;
  cachedOnlinePlayers: number;
  cachedMaxPlayers: number;
  cachedOnline: boolean;
  lastPingedAt: string | null;
  isFeatured: boolean;
  isVisible: boolean;
  sortOrder: number;
};

export const EMPTY_MODE: NetworkModeInput = {
  slug: "",
  nameEn: "",
  nameAr: "",
  categoryBadgeEn: "",
  categoryBadgeAr: "",
  descriptionEn: "",
  descriptionAr: "",
  accentColor: "#10b981",
  iconName: "Swords",
  connectAddress: "play.driftpvp.fun",
  supportedVersions: "1.8 – 1.21.11",
  pingSource: "MANUAL",
  craftyServerId: null,
  pingHost: null,
  pingPort: null,
  manualOnline: 0,
  manualMax: 100,
  manualIsOnline: true,
  isFeatured: false,
  isVisible: true,
};

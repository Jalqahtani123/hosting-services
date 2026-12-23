import type { Metadata } from "next";

/** Public storefront routes listed in /sitemap.xml (no /demo, auth, dashboard or admin). */
export const SITEMAP_PATHS = ["/", "/plans", "/configure", "/servers", "/status", "/terms", "/privacy", "/refunds"] as const;

/** Site-level description (the root layout default; pages repeat it because og tags are not inherited). */
export function siteDescription(brandName: string): string {
  return `Lag-free Minecraft server hosting by ${brandName}. Instant setup, wallet billing, full control panel.`;
}

/**
 * Page metadata with matching og/twitter tags. Next replaces `openGraph` and `twitter` per page instead of merging,
 * so each page repeats them. og:title is the page's own title (no `· brand` suffix); siteName carries the brand.
 */
export function pageMetadata({ title, description, siteName }: { title: string; description?: string; siteName?: string }): Metadata {
  return {
    title,
    ...(description ? { description } : {}),
    openGraph: { title, ...(description ? { description } : {}), ...(siteName ? { siteName } : {}), type: "website" },
    twitter: { card: "summary", title, ...(description ? { description } : {}) },
  };
}

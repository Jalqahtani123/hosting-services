import type { MetadataRoute } from "next";
import { configuredOrigin } from "@/lib/origin";
import { SITEMAP_PATHS } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Empty unless the public URL is configured (AUTH_URL / APP_URL): a sitemap needs absolute URLs. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = configuredOrigin();
  if (!origin) return [];
  return SITEMAP_PATHS.map((p) => ({ url: p === "/" ? origin : `${origin}${p}` }));
}

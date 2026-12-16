import type { MetadataRoute } from "next";
import { themeColor } from "@/lib/theme";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Installable PWA ("Add to Home Screen") — name and colors follow the storefront branding. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const s = await getSettings();
  return {
    name: `${s.brandName}. Minecraft Hosting`,
    short_name: s.brandName.slice(0, 12),
    description: "Manage your Minecraft servers, wallet and support tickets.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090b",
    theme_color: themeColor(s.primaryColor),
    lang: "en",
    dir: "auto",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "My servers", url: "/dashboard" },
      { name: "Wallet", url: "/dashboard/wallet" },
      { name: "Support", url: "/dashboard/support" },
    ],
  };
}

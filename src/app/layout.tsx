import type { Metadata, Viewport } from "next";
import { Inter, IBM_Plex_Sans_Arabic, JetBrains_Mono } from "next/font/google";
import { themeColor, themeVars } from "@/lib/theme";
import type { CSSProperties, ReactNode } from "react";
import "./globals.css";
import { getSettings } from "@/lib/settings";
import { ToastProvider } from "@/components/ui/toast";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { ClientBoot } from "@/components/pwa";
import { configuredOrigin } from "@/lib/origin";
import { siteDescription } from "@/lib/seo";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const plexArabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600", "700"], variable: "--font-plex-arabic", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

// Every page reads live data (capacity, wallet, settings) — never prerender at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const title = `${s.brandName}. Minecraft Server Hosting`;
  const description = siteDescription(s.brandName);
  // Only when AUTH_URL / APP_URL is configured: no loopback fallback ever reaches canonical or og URLs.
  let metadataBase: URL | undefined;
  try {
    const origin = configuredOrigin();
    if (origin) metadataBase = new URL(origin);
  } catch {
    metadataBase = undefined;
  }
  return {
    ...(metadataBase ? { metadataBase, alternates: { canonical: "./" } } : {}),
    title: { default: title, template: `%s · ${s.brandName}` },
    description,
    // Pages that set their own title inherit these site-level values (Next replaces openGraph, it does not merge).
    openGraph: { title, description, siteName: s.brandName, type: "website" },
    twitter: { card: "summary", title, description },
    icons: {
      icon: s.faviconUrl ? [{ url: s.faviconUrl }] : [{ url: "/favicon.ico", sizes: "any" }, { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
    },
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, title: s.brandName, statusBarStyle: "black-translucent" },
    formatDetection: { telephone: false },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const s = await getSettings();
  return { themeColor: themeColor(s.primaryColor), width: "device-width", initialScale: 1, viewportFit: "cover" };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const s = await getSettings();
  return (
    <html lang="en" dir="ltr" className={`${inter.variable} ${plexArabic.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen font-sans antialiased" style={themeVars(s.primaryColor, s.accentColor) as CSSProperties}>
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
        <ClientBoot />
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import "./globals.css";
import { getSettings } from "@/lib/settings";
import { ToastProvider } from "@/components/ui/toast";

// Every page reads live data (capacity, wallet, settings) — never prerender at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    title: { default: `${s.brandName} — Minecraft Server Hosting`, template: `%s · ${s.brandName}` },
    description: `Lag-free Minecraft server hosting by ${s.brandName}. Instant setup, wallet billing, full control panel.`,
    icons: s.faviconUrl ? [{ url: s.faviconUrl }] : undefined,
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const s = await getSettings();
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased" style={{ "--brand": s.primaryColor, "--accent": s.accentColor } as CSSProperties}>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}

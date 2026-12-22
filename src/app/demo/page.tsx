import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DemoPanel } from "@/components/demo/demo-panel";
import { resolveDemoTab } from "@/lib/demo-sim";
import type { Lang } from "@/lib/i18n-dict";

export const metadata: Metadata = {
  title: "Interactive Demo",
  description: "Try the DriftPVP control panel with a simulated server. No account needed.",
  robots: { index: false, follow: true },
};

/**
 * Public and fully client-side: no session, no database, no server actions. See src/lib/demo-sim.ts.
 * The only request data read here is the `lang` cookie and the `?tab=` deep link (validated against the tab ids).
 */
export default async function DemoPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const [{ tab }, jar] = await Promise.all([searchParams, cookies()]);
  const lang: Lang = jar.get("lang")?.value === "ar" ? "ar" : "en";
  return <DemoPanel initialTab={resolveDemoTab(tab)} lang={lang} />;
}

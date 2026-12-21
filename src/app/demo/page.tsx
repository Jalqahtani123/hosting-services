import type { Metadata } from "next";
import { DemoPanel } from "@/components/demo/demo-panel";

export const metadata: Metadata = {
  title: "Interactive Demo",
  description: "Try the DriftPVP control panel with a simulated server. No account needed.",
  robots: { index: false, follow: true },
};

/** Public and fully client-side: no session, no database, no server actions. See src/lib/demo-sim.ts. */
export default function DemoPage() {
  return <DemoPanel />;
}

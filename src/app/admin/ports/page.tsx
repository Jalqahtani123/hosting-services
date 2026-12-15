import type { Metadata } from "next";
import { pageGate } from "@/lib/page-gate";
import { scanPortsFor } from "@/lib/staff-scope";
import { PortMap } from "@/components/admin/port-map";

export const metadata: Metadata = { title: "Ports & server map" };
export const dynamic = "force-dynamic";

export default async function PortsPage() {
  const { user } = await pageGate("canViewPortScanner");
  const initial = await scanPortsFor(user);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-white">Ports &amp; server map</h1>
        <p className="text-sm text-zinc-400">Every bound port across the website database, Crafty Controller and Docker. Customer servers live in the pool; everything below it belongs to your own network.</p>
      </div>
      <PortMap initial={initial} />
    </div>
  );
}

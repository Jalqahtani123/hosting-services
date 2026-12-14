import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { getStoreData } from "@/lib/store-data";
import { AppearanceBuilder } from "@/components/admin/appearance-builder";

export const metadata: Metadata = { title: "Appearance & page builder" };

export default async function AppearancePage() {
  await requireAdmin();
  const data = await getStoreData();
  return <AppearanceBuilder data={data} />;
}

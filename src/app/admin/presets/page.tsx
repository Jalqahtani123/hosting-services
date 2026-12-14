import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { parsePresetItems } from "@/lib/catalog";
import { PresetBuilder } from "@/components/admin/preset-builder";

export const metadata: Metadata = { title: "Preset builder" };

export default async function PresetsPage() {
  await requireAdmin();
  const [s, presets] = await Promise.all([getSettings(), prisma.serverPreset.findMany({ orderBy: { sortOrder: "asc" } })]);
  return (
    <PresetBuilder
      key={presets.map((p) => `${p.id}:${p.updatedAt.getTime()}`).join("|")}
      library={parsePresetItems(s.presetLibrary)}
      presets={presets.map((p) => ({
        id: p.id, name: p.name, description: p.description, icon: p.icon, edition: p.edition, software: p.software, version: p.version,
        recommendedRamGb: p.recommendedRamGb, javaVersion: p.javaVersion, items: parsePresetItems(p.items),
        properties: Object.fromEntries(Object.entries((p.properties ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)])),
        featured: p.featured, active: p.active,
      }))}
    />
  );
}

import "server-only";
import type { Server } from "@prisma/client";
import { prisma } from "./prisma";
import { createBackup } from "./backups";
import { loadServer, prepareLocalFiles } from "./servers";
import { installModrinth } from "./modrinth";
import { parsePresetItems } from "./catalog";
import { usesLocalFiles } from "./provisioner";
import { SOFTWARE_INFO } from "./minecraft";

/** 1-click preset on an existing server: backup → software/version/Java → configs → plugins & mods. */
export async function applyPresetToServer(server: Server, presetId: string): Promise<string> {
  const preset = await prisma.serverPreset.findUnique({ where: { id: presetId } });
  if (!preset || !preset.active) throw new Error("Preset not found");
  if (SOFTWARE_INFO[preset.software].edition !== server.edition) throw new Error(`This preset is for ${SOFTWARE_INFO[preset.software].edition === "JAVA" ? "Java" : "Bedrock"} servers`);
  if (server.backupSlots > 0 && usesLocalFiles(server.provisioner)) await createBackup(server, `Before preset: ${preset.name}`);
  await prisma.server.update({
    where: { id: server.id },
    data: { presetId: preset.id, software: preset.software, version: preset.version, javaVersion: preset.javaVersion, startupDirty: true },
  });
  const updated = await loadServer(server.id);
  if (usesLocalFiles(updated.provisioner)) await prepareLocalFiles(updated);
  // Docker servers download preset plugins themselves on start (itzg MODRINTH_PROJECTS); others install now.
  let installed = 0;
  if (updated.provisioner !== "DOCKER") {
    for (const item of parsePresetItems(preset.items)) {
      if ((item.kind === "PLUGIN" || item.kind === "MOD") && item.modrinth) {
        await installModrinth(updated, item.modrinth);
        installed++;
      }
    }
  }
  return `${preset.name} installed${installed ? ` (${installed} add-ons)` : ""} — ${SOFTWARE_INFO[preset.software].label} ${preset.version}. Press Start to apply.`;
}

"use server";

import { normalizeProperties } from "@/lib/preset-properties";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { slugify } from "@/lib/utils";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import type { Software } from "@prisma/client";

const itemSchema = z.object({
  id: z.string(),
  kind: z.enum(["PLUGIN", "MOD", "CONFIG"]),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(200).optional(),
  modrinth: z.string().trim().regex(/^[a-z0-9_.-]*$/i, "Invalid Modrinth slug").max(80).optional(),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\//.test(v), "Download URLs must use https://")
    .optional(),
  path: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !v.includes(".."), "Path must stay inside the server directory")
    .optional(),
  content: z.string().max(20_000).optional(),
});

const presetSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).nullable().optional(),
  icon: z.string().trim().max(8),
  edition: z.enum(["JAVA", "BEDROCK"]),
  software: z.enum(["VANILLA", "PAPER", "PURPUR", "VELOCITY", "BUNGEECORD", "FORGE", "FABRIC", "NEOFORGE", "BEDROCK"]),
  version: z.string().min(1).max(20),
  recommendedRamGb: z.number().int().min(1).max(128),
  javaVersion: z
    .number()
    .int()
    .refine((v) => [25, 21, 17, 8].includes(v), "Java must be 25, 21, 17 or 8")
    .nullable()
    .optional(),
  items: z.array(itemSchema).max(60),
  properties: z.record(z.string()),
  featured: z.boolean(),
  active: z.boolean(),
});

export type PresetInput = z.input<typeof presetSchema>;

export async function savePreset(input: PresetInput): Promise<ActionResult<{ id: string }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = presetSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const { id, ...data } = parsed.data;
    if (SOFTWARE_INFO[data.software as Software].edition !== data.edition) return fail("Software does not match edition");
    const row = { ...data, properties: normalizeProperties(data.properties), description: data.description || null };
    let preset;
    if (id) preset = await prisma.serverPreset.update({ where: { id }, data: row });
    else {
      const count = await prisma.serverPreset.count();
      preset = await prisma.serverPreset.create({ data: { ...row, slug: `${slugify(data.name)}-${Date.now().toString(36)}`, sortOrder: count } });
    }
    await audit(admin.id, "preset.update", { type: "preset", id: preset.id }, { name: data.name, items: data.items.map((i) => i.name) });
    revalidatePath("/", "layout");
    return ok({ id: preset.id }, "Preset saved");
  });
}

export async function deletePreset(id: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await prisma.serverPreset.delete({ where: { id } });
    await audit(admin.id, "preset.update", { type: "preset", id }, { deleted: true });
    revalidatePath("/", "layout");
    return ok(undefined, "Preset deleted");
  });
}

export async function reorderPresets(ids: string[]): Promise<ActionResult> {
  return safe(async () => {
    await requireAdmin();
    await prisma.$transaction(ids.map((id, i) => prisma.serverPreset.update({ where: { id }, data: { sortOrder: i } })));
    revalidatePath("/", "layout");
    return ok();
  });
}

export async function saveLibrary(items: z.input<typeof itemSchema>[]): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = z.array(itemSchema).max(200).safeParse(items);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    await prisma.siteSettings.update({ where: { id: "default" }, data: { presetLibrary: parsed.data } });
    await audit(admin.id, "preset.update", { type: "library", id: "custom" }, { count: parsed.data.length });
    return ok(undefined, "Library saved");
  });
}

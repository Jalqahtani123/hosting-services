"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { getPlanConfig } from "@/lib/plan-config-server";
import { packageInputSchema, qarToMinor, toStorePackage, type PackageInput, type StorePackage } from "@/lib/packages";
import { slugify } from "@/lib/utils";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

function refresh() {
  for (const p of ["/", "/order", "/deploy", "/dashboard/deploy", "/admin/plans"]) revalidatePath(p);
}

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name) || "package";
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await prisma.plan.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function parse(input: PackageInput) {
  const cfg = await getPlanConfig();
  const r = packageInputSchema(cfg.maxRamGb).safeParse(input);
  return r.success ? { data: r.data } : { error: r.error.issues[0].message };
}

/** ADMIN only — creates a package at the end of the list (hidden until you switch it on). */
export async function createPackage(input: PackageInput): Promise<ActionResult<StorePackage>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const p = await parse(input);
    if (!p.data) return fail(p.error);
    const v = p.data;
    const last = await prisma.plan.aggregate({ _max: { sortOrder: true } });
    const row = await prisma.plan.create({
      data: {
        slug: await uniqueSlug(v.name),
        name: v.name,
        nameAr: v.nameAr || null,
        description: v.description || null,
        price: qarToMinor(v.priceQar),
        ramGb: v.ramGb,
        cpuCores: v.vcpu,
        maxPlayers: v.maxPlayers,
        storageGb: v.storageGb,
        active: false,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await audit(admin.id, "package.create", { type: "package", id: row.id }, { name: v.name, price: row.price, ramGb: v.ramGb, vcpu: v.vcpu, maxPlayers: v.maxPlayers });
    refresh();
    return ok(toStorePackage(row), "Package created (hidden — turn on its visibility to sell it)");
  });
}

/** ADMIN only — edits a package. Servers already bought keep the specs they were provisioned with. */
export async function updatePackage(id: string, input: PackageInput): Promise<ActionResult<StorePackage>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const p = await parse(input);
    if (!p.data) return fail(p.error);
    const v = p.data;
    const existing = await prisma.plan.findUnique({ where: { id } });
    if (!existing) return fail("Package not found");
    const row = await prisma.plan.update({
      where: { id },
      data: { name: v.name, nameAr: v.nameAr || null, description: v.description || null, price: qarToMinor(v.priceQar), ramGb: v.ramGb, cpuCores: v.vcpu, maxPlayers: v.maxPlayers, storageGb: v.storageGb },
    });
    await audit(admin.id, "package.update", { type: "package", id }, { name: v.name, before: { price: existing.price, ramGb: existing.ramGb, vcpu: existing.cpuCores, maxPlayers: existing.maxPlayers }, after: { price: row.price, ramGb: row.ramGb, vcpu: row.cpuCores, maxPlayers: row.maxPlayers } });
    refresh();
    return ok(toStorePackage(row), "Package saved");
  });
}

/** ADMIN only — shows / hides a package on the storefront and order wizard. */
export async function setPackageVisible(id: string, visible: boolean): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const row = await prisma.plan.findUnique({ where: { id } });
    if (!row) return fail("Package not found");
    await prisma.plan.update({ where: { id }, data: { active: !!visible } });
    await audit(admin.id, "package.update", { type: "package", id }, { name: row.name, visible: !!visible });
    refresh();
    return ok(undefined, visible ? "Package is now visible to customers" : "Package hidden");
  });
}

/** ADMIN only — deletes a package. Existing servers keep their specs (their package link is cleared). */
export async function deletePackage(id: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const row = await prisma.plan.findUnique({ where: { id }, include: { _count: { select: { servers: true } } } });
    if (!row) return fail("Package not found");
    await prisma.$transaction([
      prisma.server.updateMany({ where: { planId: id }, data: { planId: null } }),
      prisma.plan.delete({ where: { id } }),
    ]);
    await audit(admin.id, "package.delete", { type: "package", id }, { name: row.name, serversKept: row._count.servers });
    refresh();
    return ok(undefined, `Package “${row.name}” deleted`);
  });
}

const orderSchema = z.array(z.string().min(1)).min(1).max(200);

/** ADMIN only — persists drag-and-drop order (sortOrder = position in the given id list). */
export async function reorderPackages(ids: string[]): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = orderSchema.safeParse(ids);
    if (!parsed.success) return fail("Nothing to reorder");
    const known = await prisma.plan.findMany({ select: { id: true } });
    const knownIds = new Set(known.map((k) => k.id));
    const list = [...new Set(parsed.data)].filter((id) => knownIds.has(id));
    await prisma.$transaction(list.map((id, i) => prisma.plan.update({ where: { id }, data: { sortOrder: i } })));
    await audit(admin.id, "package.reorder", { type: "package", id: "all" }, { order: list });
    refresh();
    return ok(undefined, "Order saved");
  });
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/session";
import { audit } from "@/lib/audit";
import { sendDiscordEmbed } from "@/lib/discord";
import { ADMIN_KPIS } from "@/lib/widgets";
import { SECTION_TYPES, type HomepageSection } from "@/lib/sections";
import { CURRENCIES, toMinor } from "@/lib/money";
import { notifyWaitlist } from "@/lib/lifecycle";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export async function updateCapacity(maxSlots: number, maxRamGb: number): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    if (!Number.isInteger(maxSlots) || maxSlots < 0 || maxSlots > 10_000) return fail("Slots must be 0–10000");
    if (!Number.isInteger(maxRamGb) || maxRamGb < 0 || maxRamGb > 100_000) return fail("RAM must be 0–100000 GB");
    const before = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    await prisma.siteSettings.update({ where: { id: "default" }, data: { maxSlots, maxRamGb } });
    await audit(admin.id, "capacity.update", { type: "settings", id: "default" }, { from: { maxSlots: before.maxSlots, maxRamGb: before.maxRamGb }, to: { maxSlots, maxRamGb } });
    if (maxSlots > before.maxSlots || maxRamGb > before.maxRamGb) await notifyWaitlist();
    revalidatePath("/", "layout");
    return ok(undefined, "Capacity updated");
  });
}

export async function saveAdminLayout(order: string[]): Promise<ActionResult> {
  return safe(async () => {
    const staff = await requireStaff();
    const clean = order.filter((k) => (ADMIN_KPIS as readonly string[]).includes(k));
    await prisma.user.update({ where: { id: staff.id }, data: { adminLayout: clean } });
    return ok();
  });
}

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colors must be hex like #22c55e");
const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^(https?:\/\/|\/)/.test(v), "URLs must start with https://, http:// or /")
  .transform((v) => v || null);

const appearanceSchema = z.object({
  brandName: z.string().trim().min(1).max(60),
  logoUrl: optionalUrl,
  faviconUrl: optionalUrl,
  primaryColor: hex,
  accentColor: hex,
  currency: z.enum(CURRENCIES),
  domainSuffix: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "Enter a domain like driftpvp.fun"),
  discordInviteUrl: optionalUrl,
  topUpInstructions: z.string().max(5000),
  minTopUp: z.number().int().min(0),
  priceRamGb: z.number().int().min(0),
  priceCpuCore: z.number().int().min(0),
  priceStorage10Gb: z.number().int().min(0),
  priceDatabase: z.number().int().min(0),
  priceBackupSlot: z.number().int().min(0),
  maxCpuCores: z.number().int().min(1).max(64),
  maxStorageGb: z.number().int().min(10).max(10_000),
  maxDatabases: z.number().int().min(0).max(50),
  maxBackupSlots: z.number().int().min(0).max(100),
  homepageSections: z.array(
    z.object({
      id: z.string(),
      type: z.enum(SECTION_TYPES),
      visible: z.boolean(),
      props: z.record(z.unknown()),
    }),
  ),
  homepageSectionsAr: z.record(z.record(z.unknown())).default({}),
});

export type AppearanceInput = z.input<typeof appearanceSchema>;

export async function saveAppearance(input: AppearanceInput): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = appearanceSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const data = parsed.data;
    await prisma.siteSettings.update({
      where: { id: "default" },
      data: { ...data, homepageSections: data.homepageSections as unknown as HomepageSection[] as object[], homepageSectionsAr: data.homepageSectionsAr as object },
    });
    await audit(admin.id, "appearance.update", { type: "settings", id: "default" }, {
      brandName: data.brandName,
      currency: data.currency,
      sections: data.homepageSections.map((s) => `${s.type}${s.visible ? "" : " (hidden)"}`),
    });
    revalidatePath("/", "layout");
    return ok(undefined, "Storefront published");
  });
}

const webhookSchema = z.object({
  webhookSignups: z.string().trim(),
  webhookTopups: z.string().trim(),
  webhookOrders: z.string().trim(),
  webhookTickets: z.string().trim(),
  webhookBilling: z.string().trim(),
});

export async function saveWebhooks(input: z.input<typeof webhookSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = webhookSchema.parse(input);
    for (const v of Object.values(parsed)) {
      if (v && !/^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(v)) return fail(`Not a Discord webhook URL: ${v.slice(0, 60)}`);
    }
    await prisma.siteSettings.update({
      where: { id: "default" },
      data: Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, v || null])),
    });
    await audit(admin.id, "settings.update", { type: "settings", id: "webhooks" }, { configured: Object.entries(parsed).filter(([, v]) => v).map(([k]) => k) });
    return ok(undefined, "Webhooks saved");
  });
}

export async function testWebhook(url: string): Promise<ActionResult> {
  return safe(async () => {
    await requireAdmin();
    const s = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    const sent = await sendDiscordEmbed(url.trim(), s.brandName, {
      title: "✅ Webhook connected",
      description: `This channel will now receive notifications from **${s.brandName}**.`,
      fields: [{ name: "Sent at", value: new Date().toUTCString() }],
    });
    return sent ? ok(undefined, "Test embed delivered") : fail("Discord rejected the webhook — check the URL");
  });
}

const billingSchema = z.object({
  maxCustomerSpots: z.number().int().min(0, "Spots must be 0–100").max(100, "Spots must be 0–100"),
  /** major units; null = unlimited */
  maxOrderAmount: z.number().min(0).nullable(),
  maxWalletCap: z.number().min(0).nullable(),
  gracePeriodDays: z.number().int().min(1, "Grace period is 1–30 days").max(30, "Grace period is 1–30 days"),
});

/** Strict hosting-spot lock, spend caps and the unpaid grace period. */
export async function updateBillingRules(input: z.input<typeof billingSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = billingSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    const before = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    const data = {
      maxCustomerSpots: d.maxCustomerSpots,
      maxOrderAmount: d.maxOrderAmount === null ? null : toMinor(d.maxOrderAmount),
      maxWalletCap: d.maxWalletCap === null ? null : toMinor(d.maxWalletCap),
      gracePeriodDays: d.gracePeriodDays,
    };
    await prisma.siteSettings.update({ where: { id: "default" }, data });
    await audit(admin.id, "billing.update", { type: "settings", id: "default" }, {
      from: { maxCustomerSpots: before.maxCustomerSpots, maxOrderAmount: before.maxOrderAmount, maxWalletCap: before.maxWalletCap, gracePeriodDays: before.gracePeriodDays },
      to: data,
    });
    if (d.maxCustomerSpots > before.maxCustomerSpots) await notifyWaitlist();
    revalidatePath("/", "layout");
    return ok(undefined, "Hosting spots & billing rules updated");
  });
}

const growthSchema = z.object({
  /** major units */
  referralReward: z.number().min(0).max(10_000),
  referralFriendBonus: z.number().min(0).max(10_000),
  promoBarEnabled: z.boolean(),
  promoBarText: z.string().trim().max(160),
  promoBarTextAr: z.string().trim().max(160),
  promoBarCode: z.string().trim().toUpperCase().max(40),
  alertRamPercent: z.number().int().min(50, "RAM alert is 50–100%").max(100, "RAM alert is 50–100%"),
  alertTpsBelow: z.number().int().min(1, "TPS alert is 1–20").max(20, "TPS alert is 1–20"),
  diskGuardMinGb: z.number().int().min(0, "Disk floor is 0–10000 GB").max(10_000, "Disk floor is 0–10000 GB"),
  ramGuardMinFreeGb: z.number().int().min(0, "RAM floor is 0–1024 GB (0 = off)").max(1024, "RAM floor is 0–1024 GB (0 = off)"),
});

/** Referral rewards, the storefront promo bar, server health alert thresholds and the host disk guard. */
export async function saveGrowthSettings(input: z.input<typeof growthSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = growthSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    if (d.promoBarEnabled && !d.promoBarText) return fail("Write the promo bar text (English) before enabling it");
    if (d.promoBarCode && !(await prisma.promoCode.findUnique({ where: { code: d.promoBarCode } }))) return fail(`Promo code ${d.promoBarCode} does not exist — create it in the Promo codes tab first`);
    const data = {
      referralReward: toMinor(d.referralReward),
      referralFriendBonus: toMinor(d.referralFriendBonus),
      promoBarEnabled: d.promoBarEnabled,
      promoBarText: d.promoBarText || null,
      promoBarTextAr: d.promoBarTextAr || null,
      promoBarCode: d.promoBarCode || null,
      alertRamPercent: d.alertRamPercent,
      alertTpsBelow: d.alertTpsBelow,
      diskGuardMinGb: d.diskGuardMinGb,
      ramGuardMinFreeGb: d.ramGuardMinFreeGb,
    };
    await prisma.siteSettings.update({ where: { id: "default" }, data });
    await audit(admin.id, "settings.update", { type: "settings", id: "default" }, { growth: data });
    revalidatePath("/", "layout");
    revalidatePath("/admin/settings");
    return ok(undefined, "Saved");
  });
}

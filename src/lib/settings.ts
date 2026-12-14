import "server-only";
import { cache } from "react";
import type { SiteSettings } from "@prisma/client";
import { prisma } from "./prisma";
import { defaultHomepageSections, parseSections, type HomepageSection } from "./sections";

export async function getSettingsUncached(): Promise<SiteSettings> {
  const existing = await prisma.siteSettings.findUnique({ where: { id: "default" } });
  if (existing) return existing;
  return prisma.siteSettings.create({
    data: { id: "default", homepageSections: defaultHomepageSections() as unknown as object },
  });
}

export const getSettings = cache(getSettingsUncached);

/** Settings safe to ship to the browser (no webhook URLs). */
export type PublicSettings = Omit<
  SiteSettings,
  "webhookSignups" | "webhookTopups" | "webhookOrders" | "webhookTickets" | "homepageSections" | "presetLibrary" | "updatedAt"
> & { homepageSections: HomepageSection[] };

export function toPublicSettings(s: SiteSettings): PublicSettings {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { webhookSignups, webhookTopups, webhookOrders, webhookTickets, homepageSections, presetLibrary, updatedAt, ...rest } = s;
  return { ...rest, homepageSections: parseSections(homepageSections) };
}

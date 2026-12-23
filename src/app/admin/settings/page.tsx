import type { Metadata } from "next";
import os from "node:os";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { hostDisk } from "@/lib/disk-guard";
import { GrowthSettingsCard } from "@/components/admin/growth-settings";
import { PageHeader } from "@/components/admin/kit";
import { PromoManager } from "@/components/admin/promo-manager";

export const metadata: Metadata = { title: "Promos & growth" };

export default async function AdminSettingsPage() {
  await requireAdmin();
  const [s, promos] = await Promise.all([getSettings(), prisma.promoCode.findMany({ orderBy: { createdAt: "desc" } })]);
  return (
    <div className="space-y-8">
      <PageHeader title={<>Promos &amp; growth</>}>Referral rewards, the storefront promo bar, promo code campaigns, health alert thresholds and the host disk / RAM guards.</PageHeader>
      <PromoManager
        currency={s.currency}
        barEnabled={s.promoBarEnabled}
        promos={promos.map((p) => ({
          id: p.id, code: p.code, type: p.type, value: p.value, maxUses: p.maxUses, uses: p.uses, expiresAt: p.expiresAt?.toISOString() ?? null, active: p.active,
          barQueueOrder: p.barQueueOrder, barTextEn: p.barTextEn, barTextAr: p.barTextAr,
        }))}
      />
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-text-primary">Growth &amp; alerts</h2>
        <GrowthSettingsCard
          currency={s.currency}
          initial={{
            referralReward: s.referralReward,
            referralFriendBonus: s.referralFriendBonus,
            alertRamPercent: s.alertRamPercent,
            alertTpsBelow: s.alertTpsBelow,
            diskGuardMinGb: s.diskGuardMinGb,
            ramGuardMinFreeGb: s.ramGuardMinFreeGb,
            hostFreeRamGb: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
            disk: hostDisk(),
          }}
        />
      </section>
    </div>
  );
}

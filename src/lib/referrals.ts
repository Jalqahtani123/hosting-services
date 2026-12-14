import "server-only";
import { randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { adjustWallet } from "./wallet";
import { formatMoney } from "./money";
import { notifyUser } from "./notify";
import { makeReferralCode, normalizeReferralCode } from "./referral-code";

export async function ensureReferralCode(userId: string): Promise<string> {
  const existing = await prisma.referralCode.findUnique({ where: { userId } });
  if (existing) return existing.code;
  for (let i = 0; i < 8; i++) {
    try {
      const row = await prisma.referralCode.create({ data: { userId, code: makeReferralCode(() => randomInt(1_000_000) / 1_000_000) } });
      return row.code;
    } catch {
      const again = await prisma.referralCode.findUnique({ where: { userId } });
      if (again) return again.code;
    }
  }
  throw new Error("Could not create a referral code");
}

/** Link a new account to whoever referred it (from the `ref` cookie set by ?ref=CODE). Never throws. */
export async function attachReferral(refereeId: string, rawCode?: string | null) {
  try {
    const code = normalizeReferralCode(rawCode ?? (await cookies()).get("ref")?.value);
    if (!code) return;
    const owner = await prisma.referralCode.findUnique({ where: { code } });
    if (!owner || owner.userId === refereeId) return;
    await prisma.referralReward.create({ data: { referrerId: owner.userId, refereeId } });
  } catch {
    /* duplicate / no cookie context — ignore */
  }
}

/**
 * First paid order of a referred user: credit the referrer and the friend (inside the order transaction).
 * Returns who to notify after commit, or null.
 */
export async function rewardReferralInTx(tx: Prisma.TransactionClient, refereeId: string, paidAmount: number) {
  if (paidAmount <= 0) return null;
  const reward = await tx.referralReward.findUnique({ where: { refereeId } });
  if (!reward || reward.status !== "PENDING") return null;
  const claimed = await tx.referralReward.updateMany({ where: { id: reward.id, status: "PENDING" }, data: { status: "REWARDED", rewardedAt: new Date() } });
  if (claimed.count === 0) return null;
  const s = await tx.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
  if (s.referralReward > 0) await adjustWallet(tx, { userId: reward.referrerId, amount: s.referralReward, type: "REFERRAL_BONUS", note: "Referral reward — your friend placed their first order", reference: `ref:${reward.id}` });
  if (s.referralFriendBonus > 0) await adjustWallet(tx, { userId: refereeId, amount: s.referralFriendBonus, type: "REFERRAL_BONUS", note: "Welcome bonus — you joined with a referral link", reference: `ref:${reward.id}` });
  return { referrerId: reward.referrerId, refereeId, referrerAmount: s.referralReward, friendAmount: s.referralFriendBonus, currency: s.currency };
}

export async function notifyReferral(r: Awaited<ReturnType<typeof rewardReferralInTx>>) {
  if (!r) return;
  if (r.referrerAmount > 0) await notifyUser(r.referrerId, { title: "Referral reward 🎉", body: `Your friend placed their first order — ${formatMoney(r.referrerAmount, r.currency)} was added to your wallet.`, level: "success", link: "/dashboard/wallet" }).catch(() => undefined);
  if (r.friendAmount > 0) await notifyUser(r.refereeId, { title: "Welcome bonus", body: `${formatMoney(r.friendAmount, r.currency)} referral bonus was added to your wallet.`, level: "success", link: "/dashboard/wallet" }).catch(() => undefined);
}

export async function referralStats(userId: string) {
  const [code, rows, settings] = await Promise.all([
    ensureReferralCode(userId),
    prisma.referralReward.findMany({ where: { referrerId: userId }, select: { status: true } }),
    prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" }, select: { referralReward: true, referralFriendBonus: true, currency: true } }),
  ]);
  const rewarded = rows.filter((r) => r.status === "REWARDED").length;
  return { code, invited: rows.length, rewarded, earned: rewarded * settings.referralReward, reward: settings.referralReward, friendBonus: settings.referralFriendBonus, currency: settings.currency };
}

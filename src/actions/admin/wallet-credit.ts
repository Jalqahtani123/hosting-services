"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import { serializableTx } from "@/lib/wallet-tx";
import { effectiveLimits } from "@/lib/limits";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { formatMoney } from "@/lib/money";
import { normalizeEmail, parseAdminCreditInput, type AdminCreditInput } from "@/lib/wallet-transfer";

class OverWalletCap extends Error {
  constructor(public cap: number) {
    super("over cap");
  }
}

export type AdminWalletChange = { email: string; amount: number; balanceAfter: number; direction: "credit" | "debit" };

/**
 * ADMIN only (staff never mint wallet money): credit or deduct any customer's wallet by email, with a required reason.
 * No top-up request is needed. The change goes through adjustWallet in a serializable transaction and is audit-logged.
 */
export async function adminCreditWalletAction(input: AdminCreditInput): Promise<ActionResult<AdminWalletChange>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = parseAdminCreditInput(input);
    if (!parsed.ok) return fail(parsed.error);
    const target = await prisma.user.findUnique({ where: { email: parsed.email }, select: { id: true, email: true, maxOrderAmount: true, maxWalletCap: true } });
    if (!target) return fail("No account uses that email.");
    const settings = await getSettings();
    const { maxWalletCap } = effectiveLimits(target, settings);
    const signed = parsed.direction === "credit" ? parsed.amountMinor : -parsed.amountMinor;
    let balanceAfter = 0;
    try {
      await serializableTx(async (tx) => {
        if (parsed.direction === "credit" && maxWalletCap !== null) {
          const cur = await tx.user.findUniqueOrThrow({ where: { id: target.id }, select: { walletBalance: true } });
          if (cur.walletBalance + parsed.amountMinor > maxWalletCap) throw new OverWalletCap(maxWalletCap);
        }
        const row = await adjustWallet(tx, { userId: target.id, amount: signed, type: "ADMIN_ADJUSTMENT", note: parsed.note, actorId: admin.id, reference: "ADMIN-DIRECT" });
        balanceAfter = row.balanceAfter;
        await audit(admin.id, parsed.direction === "credit" ? "wallet.admin_credit" : "wallet.admin_debit", { type: "user", id: target.id }, { amount: parsed.amountMinor, note: parsed.note, email: target.email }, tx);
      });
    } catch (e) {
      if (e instanceof InsufficientFundsError) return fail("Cannot deduct more than the customer's current balance.");
      if (e instanceof OverWalletCap) return fail(`This would put the wallet above its cap of ${formatMoney(e.cap, settings.currency)}.`);
      throw e;
    }
    revalidatePath("/admin");
    revalidatePath("/admin/users");
    return ok({ email: target.email, amount: parsed.amountMinor, balanceAfter, direction: parsed.direction }, `${parsed.direction === "credit" ? "Credited" : "Deducted"} ${formatMoney(parsed.amountMinor, settings.currency)} ${parsed.direction === "credit" ? "to" : "from"} ${target.email}`);
  });
}

export type WalletUserHit = { email: string; name: string | null };

/** ADMIN only: quick customer lookup (email or name) for the credit form. */
export async function adminFindWalletUsersAction(query: string): Promise<ActionResult<WalletUserHit[]>> {
  return safe(async () => {
    await requireAdmin();
    const q = typeof query === "string" ? query.trim().slice(0, 80) : "";
    if (q.length < 2) return ok([]);
    const rows = await prisma.user.findMany({
      where: { OR: [{ email: { contains: normalizeEmail(q), mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { email: true, name: true },
    });
    return ok(rows);
  });
}

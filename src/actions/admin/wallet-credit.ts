"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { InsufficientFundsError } from "@/lib/wallet";
import { applyAdminWalletChange, AdminWalletCeilingError, AdminWalletDuplicateError, DUPLICATE_MESSAGE } from "@/lib/admin-wallet";
import { serializableTx } from "@/lib/wallet-tx";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { formatMoney } from "@/lib/money";
import { MAX_ADMIN_WALLET_MINOR, normalizeEmail, parseAdminCreditInput, type AdminCreditInput } from "@/lib/wallet-transfer";

export type AdminWalletChange = { email: string; amount: number; balanceAfter: number; direction: "credit" | "debit" };

/**
 * ADMIN only (staff never mint wallet money): credit or deduct any wallet (including the admin's own) by email, for free, with a required reason.
 * Customer wallet caps do not apply (an absolute ceiling does). Runs through applyAdminWalletChange in a serializable transaction and is audit-logged.
 */
export async function adminCreditWalletAction(input: AdminCreditInput): Promise<ActionResult<AdminWalletChange>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = parseAdminCreditInput(input);
    if (!parsed.ok) return fail(parsed.error);
    const target = await prisma.user.findUnique({ where: { email: parsed.email }, select: { id: true } });
    if (!target) return fail("No account uses that email.");
    const settings = await getSettings();
    let result = { email: "", balanceAfter: 0 };
    try {
      result = await serializableTx((tx) => applyAdminWalletChange(tx, { adminId: admin.id, userId: target.id, direction: parsed.direction, amountMinor: parsed.amountMinor, note: parsed.note, settings }));
    } catch (e) {
      if (e instanceof InsufficientFundsError) return fail("Cannot deduct more than the customer's current balance.");
      if (e instanceof AdminWalletCeilingError) return fail(`A wallet cannot hold more than ${formatMoney(MAX_ADMIN_WALLET_MINOR, settings.currency)}.`);
      if (e instanceof AdminWalletDuplicateError) return fail(DUPLICATE_MESSAGE);
      throw e;
    }
    revalidatePath("/admin");
    revalidatePath("/admin/users");
    return ok({ email: result.email, amount: parsed.amountMinor, balanceAfter: result.balanceAfter, direction: parsed.direction }, `${parsed.direction === "credit" ? "Credited" : "Deducted"} ${formatMoney(parsed.amountMinor, settings.currency)} ${parsed.direction === "credit" ? "to" : "from"} ${result.email}`);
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

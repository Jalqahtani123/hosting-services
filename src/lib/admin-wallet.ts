import "server-only";
import type { Prisma } from "@prisma/client";
import { adjustWallet } from "@/lib/wallet";
import { audit } from "@/lib/audit";
import { effectiveLimits } from "@/lib/limits";
import { ADMIN_DIRECT_REFERENCE, MAX_ADMIN_WALLET_MINOR } from "@/lib/wallet-transfer";

/** Thrown when a free admin credit would push a wallet past the absolute ceiling (the int4 column is the real limit). */
export class AdminWalletCeilingError extends Error {
  constructor() {
    super("over admin ceiling");
  }
}

/** Thrown when the same admin just made the identical change to the same wallet (double submit). */
export class AdminWalletDuplicateError extends Error {
  constructor() {
    super("duplicate admin wallet change");
  }
}

export const DUPLICATE_MESSAGE = "This looks like a duplicate submission, wait a few seconds.";
const DUPLICATE_WINDOW_MS = 5_000;

/**
 * The ONE place an ADMIN credits or debits a wallet for free. Callers must have passed requireAdmin and run this inside
 * a serializable transaction. Customer wallet caps do not apply here (an absolute ceiling does); no other code path may use this.
 * Debits keep adjustWallet's InsufficientFundsError protection.
 */
export async function applyAdminWalletChange(
  tx: Prisma.TransactionClient,
  input: { adminId: string; userId: string; direction: "credit" | "debit"; amountMinor: number; note: string; settings: { maxOrderAmount: number | null; maxWalletCap: number | null } },
): Promise<{ email: string; balanceAfter: number }> {
  const target = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { email: true, walletBalance: true, maxOrderAmount: true, maxWalletCap: true } });
  let overCap: number | null = null;
  if (input.direction === "credit") {
    if (target.walletBalance + input.amountMinor > MAX_ADMIN_WALLET_MINOR) throw new AdminWalletCeilingError();
    const { maxWalletCap } = effectiveLimits(target, input.settings);
    if (maxWalletCap !== null && target.walletBalance + input.amountMinor > maxWalletCap) overCap = maxWalletCap;
  }
  const signed = input.direction === "credit" ? input.amountMinor : -input.amountMinor;
  const dup = await tx.walletTransaction.findFirst({
    where: { userId: input.userId, actorId: input.adminId, reference: ADMIN_DIRECT_REFERENCE, amount: signed, note: input.note, createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) } },
    select: { id: true },
  });
  if (dup) throw new AdminWalletDuplicateError();
  const row = await adjustWallet(tx, {
    userId: input.userId,
    amount: signed,
    type: "ADMIN_ADJUSTMENT",
    note: input.note,
    actorId: input.adminId,
    reference: ADMIN_DIRECT_REFERENCE,
  });
  await audit(
    input.adminId,
    input.direction === "credit" ? "wallet.admin_credit" : "wallet.admin_debit",
    { type: "user", id: input.userId },
    { amount: input.amountMinor, note: input.note, email: target.email, ...(overCap !== null ? { overCap: true, cap: overCap } : {}), ...(input.adminId === input.userId ? { self: true } : {}) },
    tx,
  );
  return { email: target.email, balanceAfter: row.balanceAfter };
}

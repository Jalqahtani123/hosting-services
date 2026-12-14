import "server-only";
import type { Prisma, WalletTxType } from "@prisma/client";

export class InsufficientFundsError extends Error {
  constructor() {
    super("Insufficient wallet balance");
  }
}

/**
 * Atomically adjusts a wallet and writes the ledger entry. Must run inside a transaction.
 * Debits use a conditional update so concurrent purchases can never overdraw the wallet.
 */
export async function adjustWallet(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    amount: number;
    type: WalletTxType;
    note?: string | null;
    actorId?: string | null;
    serverId?: string | null;
    ticketId?: number | null;
    reference?: string | null;
  },
) {
  const amount = Math.trunc(input.amount);
  if (amount === 0) throw new Error("Amount must not be zero");
  if (amount < 0) {
    const res = await tx.user.updateMany({
      where: { id: input.userId, walletBalance: { gte: -amount } },
      data: { walletBalance: { increment: amount } },
    });
    if (res.count === 0) throw new InsufficientFundsError();
  } else {
    await tx.user.update({ where: { id: input.userId }, data: { walletBalance: { increment: amount } } });
  }
  const user = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { walletBalance: true } });
  return tx.walletTransaction.create({
    data: {
      userId: input.userId,
      type: input.type,
      amount,
      balanceAfter: user.walletBalance,
      note: input.note ?? null,
      actorId: input.actorId ?? null,
      serverId: input.serverId ?? null,
      ticketId: input.ticketId ?? null,
      reference: input.reference ?? null,
    },
  });
}

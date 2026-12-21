"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { audit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import { serializableTx } from "@/lib/wallet-tx";
import { effectiveLimits } from "@/lib/limits";
import { allowHit } from "@/lib/rate-limit";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { formatMoney } from "@/lib/money";
import { MAX_SAVED_RECIPIENTS, normalizeEmail, parseTransferInput, TRANSFER_RATE_LIMIT, transferInNote, transferOutNote, transferReference, type TransferInput } from "@/lib/wallet-transfer";

export type WalletTransferResult = { reference: string; recipientEmail: string; amount: number; balanceAfter: number };

class RecipientCapExceeded extends Error {}

/**
 * Customer: send wallet balance to another account by email. The debit and the credit happen in one serializable
 * transaction through adjustWallet, so either both land or neither does, and the sender can never go below zero.
 * The recipient is remembered in the sender's saved recipients.
 */
export async function transferWalletAction(input: TransferInput): Promise<ActionResult<WalletTransferResult>> {
  return safe(async () => {
    const user = await requireUser();
    if (!allowHit(`wallet-transfer:${user.id}`, TRANSFER_RATE_LIMIT.limit, TRANSFER_RATE_LIMIT.windowMs)) return fail("Too many transfers, try again in a minute.");
    const parsed = parseTransferInput(input);
    if (!parsed.ok) return fail(parsed.error);
    if (parsed.email === normalizeEmail(user.email)) return fail("You can't send wallet balance to yourself.");

    const recipient = await prisma.user.findUnique({ where: { email: parsed.email }, select: { id: true, email: true, name: true, status: true, isActive: true, maxOrderAmount: true, maxWalletCap: true } });
    if (!recipient || recipient.status !== "ACTIVE" || !recipient.isActive) return fail("No active account uses that email.");
    if (recipient.id === user.id) return fail("You can't send wallet balance to yourself.");

    const settings = await getSettings();
    const { maxWalletCap } = effectiveLimits(recipient, settings);
    const reference = transferReference();
    let balanceAfter = 0;
    try {
      await serializableTx(async (tx) => {
        if (maxWalletCap !== null) {
          const current = await tx.user.findUniqueOrThrow({ where: { id: recipient.id }, select: { walletBalance: true } });
          if (current.walletBalance + parsed.amountMinor > maxWalletCap) throw new RecipientCapExceeded();
        }
        const out = await adjustWallet(tx, { userId: user.id, amount: -parsed.amountMinor, type: "TRANSFER_OUT", note: transferOutNote(recipient.email, parsed.note), actorId: user.id, reference });
        balanceAfter = out.balanceAfter;
        await adjustWallet(tx, { userId: recipient.id, amount: parsed.amountMinor, type: "TRANSFER_IN", note: transferInNote(user.email, parsed.note), actorId: user.id, reference });
        await tx.walletRecipient.upsert({
          where: { ownerId_recipientId: { ownerId: user.id, recipientId: recipient.id } },
          create: { ownerId: user.id, recipientId: recipient.id },
          update: { lastUsedAt: new Date() },
        });
        const extra = await tx.walletRecipient.findMany({ where: { ownerId: user.id }, orderBy: { lastUsedAt: "desc" }, skip: MAX_SAVED_RECIPIENTS, select: { id: true } });
        if (extra.length) await tx.walletRecipient.deleteMany({ where: { id: { in: extra.map((r) => r.id) } } });
        await audit(user.id, "wallet.transfer", { type: "user", id: recipient.id }, { amount: parsed.amountMinor, reference, to: recipient.email }, tx);
      });
    } catch (e) {
      if (e instanceof InsufficientFundsError) return fail("Your wallet balance is too low for this transfer.");
      if (e instanceof RecipientCapExceeded) return fail("That account can't hold this much wallet balance.");
      throw e;
    }

    void notifyUser(recipient.id, { title: "You received wallet balance", body: `${formatMoney(parsed.amountMinor, settings.currency)} was added to your wallet by another customer (${reference}).`, level: "success", link: "/dashboard/wallet" }).catch((e) => console.error("[wallet-transfer] notify failed", e));
    revalidatePath("/dashboard/wallet");
    return ok({ reference, recipientEmail: recipient.email, amount: parsed.amountMinor, balanceAfter }, `Sent ${formatMoney(parsed.amountMinor, settings.currency)} to ${recipient.email}`);
  });
}

/** Customer: forget one saved recipient. Only the owner's own rows can be removed. */
export async function removeSavedRecipientAction(id: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    if (typeof id !== "string" || !id) return fail("Recipient not found");
    const res = await prisma.walletRecipient.deleteMany({ where: { id, ownerId: user.id } });
    if (!res.count) return fail("Recipient not found");
    revalidatePath("/dashboard/wallet");
    return ok(undefined, "Recipient removed");
  });
}

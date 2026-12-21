import "server-only";
import { Prisma } from "@prisma/client";
import { adjustWallet } from "./wallet";
import { audit } from "./audit";
import { effectiveLimits } from "./limits";
import { formatMoney } from "./money";
import { GATEWAY_CURRENCY } from "./gateways";
import { containsCardNumber, isValidLast4, validateManualReference } from "./topup-audit";

export class TopupError extends Error {}
const NO_CARD_NUMBER_MESSAGE = "Do not enter a card number or long digit sequence, describe the payment without it.";

export async function assertWithinCap(tx: Prisma.TransactionClient, userId: string, amount: number) {
  const [user, found] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: userId } }), tx.siteSettings.findUnique({ where: { id: "default" } })]);
  // A missing settings row must not block crediting paid money: fall back to "no global cap, QAR".
  const settings = found ?? { currency: GATEWAY_CURRENCY, maxOrderAmount: null, maxWalletCap: null };
  const { maxWalletCap } = effectiveLimits(user, settings);
  if (maxWalletCap !== null && user.walletBalance + amount > maxWalletCap) {
    throw new TopupError(`This would put the wallet above its cap of ${formatMoney(maxWalletCap, settings.currency)}. Raise this customer's wallet cap first.`);
  }
}

/**
 * Credits a payment the gateway confirmed as paid but that never reached the wallet. Must run in a SERIALIZABLE
 * transaction. The conditional updateMany on creditStatus = PAID_UNCREDITED is the idempotency lock: a second
 * attempt (double click, two admins) matches no row and fails without touching the wallet.
 */
export async function creditPaidUncredited(tx: Prisma.TransactionClient, input: { paymentId: string; adminId: string; note: string }) {
  const note = input.note.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (containsCardNumber(note)) throw new TopupError(NO_CARD_NUMBER_MESSAGE);
  const payment = await tx.payment.findUnique({ where: { id: input.paymentId } });
  if (!payment) throw new TopupError("Payment not found");
  if (payment.creditStatus !== "PAID_UNCREDITED" || payment.walletTxId) throw new TopupError("This payment is not awaiting a wallet credit (already credited?)");
  if (!(payment.amount > 0)) throw new TopupError("Payment amount is invalid");
  if (payment.currency.toUpperCase() !== GATEWAY_CURRENCY) throw new TopupError(`This payment is in ${payment.currency}, only ${GATEWAY_CURRENCY} payments can be credited to a wallet`);
  // Rows the settle flow marked FAILED are gateway mismatches. Only an amount mismatch with a recorded QAR figure is safe to
  // credit (the smaller of stored and reported); a currency mismatch or an unknown reported amount must go through the manual log.
  let creditAmount = payment.amount;
  if (payment.status === "FAILED") {
    if (!(payment.reportedAmount != null && payment.reportedAmount > 0)) {
      throw new TopupError("The gateway reported a different currency or an unknown amount for this payment. Verify it with the gateway, then use the Manual Top-Up log instead.");
    }
    creditAmount = Math.min(payment.amount, payment.reportedAmount);
  }
  const now = new Date();
  const claimed = await tx.payment.updateMany({
    where: { id: payment.id, creditStatus: "PAID_UNCREDITED", walletTxId: null },
    data: { creditStatus: "PAID_CREDITED", status: "PAID", paidAt: payment.paidAt ?? now, creditedAt: now, creditedByAdminId: input.adminId, adminNote: note },
  });
  if (claimed.count !== 1) throw new TopupError("This payment is not awaiting a wallet credit (already credited?)");
  await assertWithinCap(tx, payment.userId, creditAmount);
  const walletTx = await adjustWallet(tx, {
    userId: payment.userId,
    amount: creditAmount,
    type: "DEPOSIT",
    note: `Admin-verified top-up credit (${payment.provider})`,
    reference: `${payment.provider}:${payment.providerRef}`,
    actorId: input.adminId,
  });
  await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: "Wallet top-up (admin verified)", amount: creditAmount }] } });
  await tx.payment.update({ where: { id: payment.id }, data: { walletTxId: walletTx.id } });
  await audit(input.adminId, "wallet.topup_audit_credit", { type: "payment", id: payment.id }, { userId: payment.userId, amount: creditAmount, ref: payment.providerRef, note, at: now.toISOString() }, tx);
  return { walletTxId: walletTx.id, amount: creditAmount, userId: payment.userId };
}

/** Logs a top-up the admin verified out-of-band (cash, bank, card terminal) and credits it exactly once per reference. SERIALIZABLE transaction. */
export async function logManualTopup(tx: Prisma.TransactionClient, input: { userId: string; amount: number; last4: string; reference: string; adminId: string }) {
  if (containsCardNumber(input.reference)) throw new TopupError(NO_CARD_NUMBER_MESSAGE);
  const reference = validateManualReference(input.reference);
  if (!reference) throw new TopupError("Enter a reference note of 4 to 80 characters");
  if (!isValidLast4(input.last4)) throw new TopupError("Card last 4 must be exactly 4 digits");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new TopupError("Enter an amount greater than zero");
  const providerRef = `MANUAL:${reference}`;
  if (await tx.payment.findUnique({ where: { providerRef }, select: { id: true } })) throw new TopupError("That reference was already logged, it will not be credited twice");
  await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { id: true } });
  await assertWithinCap(tx, input.userId, input.amount);
  const now = new Date();
  const payment = await tx.payment.create({
    data: { provider: "MANUAL", providerRef, userId: input.userId, amount: input.amount, currency: GATEWAY_CURRENCY, status: "PAID", paidAt: now, cardLast4: input.last4, source: "MANUAL", creditStatus: "PAID_CREDITED", creditedAt: now, creditedByAdminId: input.adminId, adminNote: reference },
  });
  const walletTx = await adjustWallet(tx, { userId: input.userId, amount: input.amount, type: "DEPOSIT", note: `Verified manual top-up (card •••• ${input.last4})`, reference: providerRef, actorId: input.adminId });
  await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: "Wallet top-up (manual, verified)", amount: input.amount }] } });
  await tx.payment.update({ where: { id: payment.id }, data: { walletTxId: walletTx.id } });
  await audit(input.adminId, "wallet.topup_manual", { type: "payment", id: payment.id }, { userId: input.userId, amount: input.amount, last4: input.last4, ref: reference, at: now.toISOString() }, tx);
  return { paymentId: payment.id, walletTxId: walletTx.id };
}

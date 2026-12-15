import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { adjustWallet } from "./wallet";
import { audit } from "./audit";
import { notifyUser } from "./notify";
import { notifyDiscord } from "./discord";
import { formatMoney } from "./money";
import { requestOrigin } from "./request-origin";
import { decidePaymentCredit } from "./payment-decision";
import { GATEWAY_CURRENCY, type GatewayId } from "./gateways";
import { classifyRemote, createSkipCashPayment, fetchSkipCashPayment, splitName } from "./skipcash";

const PROVIDER_LABEL: Record<GatewayId, { note: string; line: string; via: string }> = {
  STRIPE: { note: "Online top-up (Apple Pay / Google Pay / card via Stripe)", line: "Wallet top-up via Stripe", via: "Stripe" },
  SKIPCASH: { note: "Online top-up (NAPS / Visa / Mastercard via SkipCash)", line: "Wallet top-up via SkipCash", via: "SkipCash" },
};

export type SettleResult = "credited" | "duplicate" | "ignored" | "failed";

/**
 * Credits the wallet exactly once for a provider payment. The amount credited is ALWAYS the stored Payment row's
 * amount (created server-side before the customer was sent to the gateway), and only when the verified provider
 * report agrees with it. The PENDING -> PAID updateMany is the idempotency lock: a retried webhook, or two
 * concurrent deliveries, can only win it once.
 */
export async function settleOnlinePayment(input: { provider: GatewayId; providerRef: string; paid: boolean; amount: number | null; currency: string | null }): Promise<SettleResult> {
  const payment = await prisma.payment.findUnique({ where: { providerRef: input.providerRef } });
  const decision = decidePaymentCredit(payment, { provider: input.provider, paid: input.paid, amount: input.amount, currency: input.currency });
  if (decision.action === "duplicate") return "duplicate";
  if (decision.action === "ignore") return "ignored";
  if (decision.action === "fail") {
    console.error(`[payments] ${input.provider} ${input.providerRef}: ${decision.reason}`);
    await prisma.payment.updateMany({ where: { id: payment!.id, status: "PENDING" }, data: { status: "FAILED" } });
    return "failed";
  }
  const p = payment!;
  const label = PROVIDER_LABEL[input.provider];
  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({ where: { id: p.id, status: "PENDING" }, data: { status: "PAID", paidAt: new Date() } });
    if (!claimed.count) return "duplicate" as const;
    const walletTx = await adjustWallet(tx, { userId: p.userId, amount: p.amount, type: "DEPOSIT", note: label.note, reference: `${input.provider}:${input.providerRef}` });
    await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: label.line, amount: p.amount }] } });
    await tx.payment.update({ where: { id: p.id }, data: { walletTxId: walletTx.id } });
    await audit(null, "wallet.credit", { type: "user", id: p.userId }, { amount: p.amount, via: input.provider.toLowerCase(), ref: input.providerRef }, tx);
    return "credited" as const;
  });
  if (result === "credited") {
    const money = formatMoney(p.amount, p.currency);
    await notifyUser(p.userId, { title: `✅ ${money} added to your wallet`, body: "Your online payment was successful.", level: "success", link: "/dashboard/wallet", email: false });
    void notifyDiscord("topup", "💳 Online payment received", `${money} credited automatically via ${label.via}.`);
  }
  return result;
}

/** Marks a still-pending payment FAILED (provider reported cancelled / failed / rejected). */
export async function failPendingPayment(providerRef: string): Promise<void> {
  await prisma.payment.updateMany({ where: { providerRef, status: "PENDING" }, data: { status: "FAILED" } });
}

/** Starts a SkipCash hosted payment for `amount` (QAR minor units) and records the PENDING Payment row. */
export async function startSkipCashCheckout(user: { id: string; name: string | null; email: string }, amount: number): Promise<string> {
  const origin = await requestOrigin();
  if (!origin) throw new Error("Can't work out this site's address for the SkipCash return link, set AUTH_URL");
  const transactionId = `wt_${randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const { paymentId, payUrl } = await createSkipCashPayment({
    uid: randomUUID(),
    amount,
    transactionId,
    customer: { ...splitName(user.name, user.email), phone: "00000000", email: user.email },
    custom1: user.id,
    returnUrl: `${origin}/dashboard/wallet?paid=1&gateway=skipcash`,
  });
  await prisma.payment.create({ data: { provider: "SKIPCASH", providerRef: paymentId, userId: user.id, amount, currency: GATEWAY_CURRENCY } });
  return payUrl;
}

/**
 * Settles a SkipCash payment ONLY after asking SkipCash itself, by payment id, whether it is paid. Neither a redirect
 * query string nor a webhook body is enough on its own. "unverified" means SkipCash could not be reached: nothing is credited.
 * Credits stay idempotent through settleOnlinePayment.
 */
export async function verifyAndSettleSkipCash(paymentId: string): Promise<SettleResult | "pending" | "unverified"> {
  const remote = await fetchSkipCashPayment(paymentId);
  const outcome = classifyRemote(remote);
  if (outcome === "unverified" || outcome === "pending") return outcome;
  if (outcome === "failed") {
    await failPendingPayment(paymentId);
    return "failed";
  }
  return settleOnlinePayment({ provider: "SKIPCASH", providerRef: paymentId, paid: true, amount: remote!.amount, currency: null });
}

/** Re-checks this user's recent pending SkipCash payments (the customer just came back from the payment page, or the webhook was missed). */
export async function reconcilePendingSkipCash(userId: string): Promise<number> {
  const pending = await prisma.payment.findMany({
    where: { userId, provider: "SKIPCASH", status: "PENDING", createdAt: { gt: new Date(Date.now() - 48 * 3_600_000) } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { providerRef: true },
  });
  let credited = 0;
  for (const p of pending) if ((await verifyAndSettleSkipCash(p.providerRef)) === "credited") credited++;
  return credited;
}

import "server-only";
import { prisma } from "./prisma";
import { adjustWallet } from "./wallet";
import { audit } from "./audit";
import { notifyUser } from "./notify";
import { notifyDiscord } from "./discord";
import { formatMoney } from "./money";
import { requestOrigin } from "./request-origin";

/**
 * Optional instant top-ups through Stripe Checkout (Apple Pay / Google Pay / cards are shown on Stripe's own
 * hosted page — no card fields are ever rendered on this site). Disabled unless both keys are set:
 *   STRIPE_SECRET_KEY=sk_live_…   STRIPE_WEBHOOK_SECRET=whsec_…
 */
export function stripeConfigured(): boolean {
  return !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

function form(data: Record<string, string | number>) {
  return new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString();
}

export async function createCheckoutSession(user: { id: string; email: string }, amount: number, currency: string): Promise<string> {
  const origin = await requestOrigin();
  if (!origin) throw new Error("Can't work out this site's address for the Stripe return link — set AUTH_URL");
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form({
      mode: "payment",
      "line_items[0][quantity]": 1,
      "line_items[0][price_data][currency]": currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": amount,
      "line_items[0][price_data][product_data][name]": "Wallet top-up",
      customer_email: user.email,
      client_reference_id: user.id,
      "metadata[userId]": user.id,
      "metadata[amount]": amount,
      // back to the host the customer paid from (tunnel domain or LAN IP:port)
      success_url: `${origin}/dashboard/wallet?paid=1`,
      cancel_url: `${origin}/dashboard/wallet?cancelled=1`,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json()) as { id?: string; url?: string; error?: { message: string } };
  if (!res.ok || !json.id || !json.url) throw new Error(json.error?.message ?? `Stripe error ${res.status}`);
  await prisma.payment.create({ data: { provider: "STRIPE", providerRef: json.id, userId: user.id, amount, currency: currency.toUpperCase() } });
  return json.url;
}

type Session = { id: string; payment_status: string; amount_total: number | null; currency: string | null; metadata?: Record<string, string> };

/** Credits the wallet exactly once per Checkout Session (PENDING → PAID transition is the idempotency lock). */
export async function creditStripeSession(session: Session): Promise<"credited" | "duplicate" | "ignored"> {
  if (session.payment_status !== "paid") return "ignored";
  const payment = await prisma.payment.findUnique({ where: { providerRef: session.id } });
  if (!payment) return "ignored";
  if (session.amount_total !== payment.amount || (session.currency ?? "").toUpperCase() !== payment.currency) {
    console.error(`[stripe] amount/currency mismatch for ${session.id}`);
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    return "ignored";
  }
  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({ where: { id: payment.id, status: "PENDING" }, data: { status: "PAID", paidAt: new Date() } });
    if (!claimed.count) return "duplicate" as const;
    const walletTx = await adjustWallet(tx, {
      userId: payment.userId,
      amount: payment.amount,
      type: "DEPOSIT",
      note: "Instant top-up (Apple Pay / Google Pay / card via Stripe)",
      reference: session.id,
    });
    await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: "Wallet top-up — Stripe Checkout", amount: payment.amount }] } });
    await tx.payment.update({ where: { id: payment.id }, data: { walletTxId: walletTx.id } });
    await audit(null, "wallet.credit", { type: "user", id: payment.userId }, { amount: payment.amount, via: "stripe", session: session.id }, tx);
    return "credited" as const;
  });
  if (result === "credited") {
    const money = formatMoney(payment.amount, payment.currency);
    await notifyUser(payment.userId, { title: `✅ ${money} added to your wallet`, body: "Your instant top-up was successful.", level: "success", link: "/dashboard/wallet", email: false });
    void notifyDiscord("topup", "💳 Instant top-up paid", `${money} credited automatically via Stripe.`);
  }
  return result;
}

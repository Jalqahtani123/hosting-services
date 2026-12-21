import "server-only";
import { prisma } from "./prisma";
import { settleOnlinePayment, type SettleResult } from "./payments";
import { stripeKeysPresent, GATEWAY_CURRENCY } from "./gateways";
import { requestOrigin } from "./request-origin";
import { cardFromStripeCharge, type CardInfo } from "./topup-audit";

/**
 * Online top-ups through Stripe Checkout (Apple Pay / Google Pay / cards are shown on Stripe's own
 * hosted page — no card fields are ever rendered on this site). Disabled unless both keys are set:
 *   STRIPE_SECRET_KEY=sk_live_…   STRIPE_WEBHOOK_SECRET=whsec_…
 */
export function stripeConfigured(): boolean {
  return stripeKeysPresent(process.env);
}

function form(data: Record<string, string | number>) {
  return new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString();
}

/** Creates a hosted Checkout Session in QAR. Payment methods are left automatic so Apple Pay / Google Pay / cards appear per device. */
export async function createCheckoutSession(user: { id: string; email: string }, amount: number): Promise<string> {
  const currency = GATEWAY_CURRENCY;
  const origin = await requestOrigin();
  if (!origin) throw new Error("Can't work out this site's address for the Stripe return link, set AUTH_URL");
  const res = await fetch(`${process.env.STRIPE_API_BASE || "https://api.stripe.com"}/v1/checkout/sessions`, {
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

type Session = { id: string; payment_status: string; amount_total: number | null; currency: string | null; payment_intent?: string | null };

/** Card audit: asks Stripe for the PaymentIntent's latest charge and keeps ONLY card brand + last 4. Never throws; a missing card never blocks a credit. */
export async function fetchStripeCard(paymentIntentId: string | null | undefined): Promise<CardInfo> {
  if (!paymentIntentId || !/^pi_[A-Za-z0-9_]+$/.test(paymentIntentId)) return { last4: null, brand: null };
  try {
    const res = await fetch(`${process.env.STRIPE_API_BASE || "https://api.stripe.com"}/v1/payment_intents/${paymentIntentId}?expand[]=latest_charge`, {
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { last4: null, brand: null };
    const pi = (await res.json()) as { latest_charge?: unknown };
    return cardFromStripeCharge(pi.latest_charge);
  } catch {
    return { last4: null, brand: null };
  }
}

/** Credits the wallet exactly once per Checkout Session (see settleOnlinePayment). */
export async function creditStripeSession(session: Session): Promise<SettleResult> {
  const paid = session.payment_status === "paid";
  const card = paid ? await fetchStripeCard(session.payment_intent) : undefined;
  return settleOnlinePayment({ provider: "STRIPE", providerRef: session.id, paid, amount: session.amount_total, currency: session.currency, card });
}

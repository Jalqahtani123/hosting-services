/** Helpers for the QA specs: correctly signed Stripe + SkipCash webhook deliveries against the running app. */
import crypto from "node:crypto";

export const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_test";
export const SKIPCASH_WEBHOOK_SECRET = process.env.SKIPCASH_WEBHOOK_SECRET ?? "skipcash_webhook_test";
export const APP_BASE = process.env.E2E_BASE_URL ?? "http://localhost:3081";

/** Stripe-Signature header: `t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<payload>">`. */
export function stripeSignature(payload: string, secret = STRIPE_WEBHOOK_SECRET, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest("hex")}`;
}

export function stripeCheckoutCompletedBody(sessionId: string, amountMinor: number, currency = "qar"): string {
  return JSON.stringify({
    id: `evt_${crypto.randomBytes(8).toString("hex")}`,
    object: "event",
    type: "checkout.session.completed",
    data: { object: { id: sessionId, object: "checkout.session", payment_status: "paid", amount_total: amountMinor, currency } },
  });
}

export async function postStripeWebhook(sessionId: string, amountMinor: number, opts: { secret?: string; currency?: string } = {}): Promise<{ status: number; json: unknown }> {
  const payload = stripeCheckoutCompletedBody(sessionId, amountMinor, opts.currency);
  const res = await fetch(`${APP_BASE}/api/webhooks/stripe`, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": stripeSignature(payload, opts.secret) }, body: payload });
  return { status: res.status, json: await res.json().catch(() => null) };
}

/** SkipCash signs `PaymentId, Amount, StatusId, TransactionId, Custom1, VisaId` (non-empty only, `Name=value` joined by `,`). */
export function skipCashSignature(fields: Record<string, string | number>, secret = SKIPCASH_WEBHOOK_SECRET): string {
  const order = ["PaymentId", "Amount", "StatusId", "TransactionId", "Custom1", "VisaId"];
  const s = order.filter((k) => fields[k] !== undefined && String(fields[k]) !== "").map((k) => `${k}=${fields[k]}`).join(",");
  return crypto.createHmac("sha256", secret).update(s, "utf8").digest("base64");
}

export async function postSkipCashWebhook(input: { paymentId: string; amount: string; userId: string; transactionId?: string; statusId?: number; secret?: string }): Promise<{ status: number; json: unknown }> {
  const fields = { PaymentId: input.paymentId, Amount: input.amount, StatusId: input.statusId ?? 2, TransactionId: input.transactionId ?? "", Custom1: input.userId, VisaId: "" };
  const res = await fetch(`${APP_BASE}/api/webhooks/skipcash`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: skipCashSignature(fields, input.secret) }, body: JSON.stringify(fields) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

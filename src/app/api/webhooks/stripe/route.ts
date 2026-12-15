import { NextResponse } from "next/server";
import { verifyStripeSignature } from "@/lib/stripe-sig";
import { creditStripeSession, stripeConfigured } from "@/lib/stripe";
import { failPendingPayment } from "@/lib/payments";

export const dynamic = "force-dynamic";

type StripeEvent = { type: string; data: { object: Parameters<typeof creditStripeSession>[0] } };

/** Stripe → us. Signature-verified (HMAC over the raw body, 5-minute tolerance); credits are idempotent per Checkout Session. */
export async function POST(req: Request) {
  if (!stripeConfigured()) return NextResponse.json({ error: "Stripe not configured" }, { status: 503 });
  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET!)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const result = await creditStripeSession(event.data.object);
    return NextResponse.json({ received: true, result });
  }
  if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    await failPendingPayment(event.data.object.id);
    return NextResponse.json({ received: true, result: "failed" });
  }
  return NextResponse.json({ received: true, result: "ignored" });
}

import { NextResponse } from "next/server";
import { verifyStripeSignature } from "@/lib/stripe-sig";
import { creditStripeSession, stripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/** Stripe → us. Signature-verified; credits are idempotent per Checkout Session. */
export async function POST(req: Request) {
  if (!stripeConfigured()) return NextResponse.json({ error: "Stripe not configured" }, { status: 503 });
  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET!)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  const event = JSON.parse(payload) as { type: string; data: { object: Parameters<typeof creditStripeSession>[0] } };
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const result = await creditStripeSession(event.data.object);
    return NextResponse.json({ received: true, result });
  }
  return NextResponse.json({ received: true, result: "ignored" });
}

import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { createCheckoutSession, stripeConfigured } from "@/lib/stripe";
import { validateTopUpAmount } from "@/lib/topup";
import { toMinor } from "@/lib/money";

export const dynamic = "force-dynamic";

/** Starts a Stripe Checkout Session for a wallet top-up and returns the hosted payment page URL. */
export async function POST(req: Request) {
  if (!stripeConfigured()) return NextResponse.json({ error: "Instant Apple Pay / card checkout isn't enabled yet — use the transfer tab." }, { status: 503 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { amount?: number };
  const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
  const amount = toMinor(Number(body.amount));
  const invalid = validateTopUpAmount(user, settings, amount);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  try {
    const url = await createCheckoutSession(user, amount, settings.currency);
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Stripe error" }, { status: 502 });
  }
}

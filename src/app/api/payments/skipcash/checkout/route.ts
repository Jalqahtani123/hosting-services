import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { skipCashKeysPresent } from "@/lib/gateways";
import { startSkipCashCheckout } from "@/lib/payments";
import { validateTopUpAmount } from "@/lib/topup";
import { toMinor } from "@/lib/money";

export const dynamic = "force-dynamic";

/** Starts a SkipCash hosted payment (NAPS / Visa / Mastercard) for a wallet top-up and returns its payment page URL. */
export async function POST(req: Request) {
  if (!skipCashKeysPresent(process.env)) return NextResponse.json({ error: "SkipCash payments aren't enabled yet" }, { status: 503 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { amount?: number };
  const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
  const amount = toMinor(Number(body.amount));
  const invalid = validateTopUpAmount(user, settings, amount);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  try {
    const url = await startSkipCashCheckout(user, amount);
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "SkipCash error" }, { status: 502 });
  }
}

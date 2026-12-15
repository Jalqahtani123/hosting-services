import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { skipCashKeysPresent } from "@/lib/gateways";
import { SKIPCASH_STATUS, parseWebhookPayload, skipCashConfig, verifyWebhookSignature } from "@/lib/skipcash";
import { failPendingPayment, verifyAndSettleSkipCash } from "@/lib/payments";

export const dynamic = "force-dynamic";

async function readBody(req: Request): Promise<unknown> {
  const text = await req.text();
  try {
    return JSON.parse(text);
  } catch {
    return Object.fromEntries(new URLSearchParams(text));
  }
}

/**
 * SkipCash → us. The Authorization header is an HMAC-SHA256 (base64) of the signed payload fields keyed with
 * SKIPCASH_WEBHOOK_SECRET; anything unsigned or tampered is rejected. Credits are idempotent per SkipCash payment id
 * (unique Payment.providerRef + PENDING -> PAID claim in a transaction) and the amount credited is the stored one.
 */
export async function POST(req: Request) {
  if (!skipCashKeysPresent(process.env)) return NextResponse.json({ error: "SkipCash not configured" }, { status: 503 });
  const cfg = skipCashConfig(process.env);
  const hook = parseWebhookPayload(await readBody(req));
  if (!hook) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  if (!verifyWebhookSignature(hook, req.headers.get("authorization"), cfg.webhookSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  if (hook.StatusId === SKIPCASH_STATUS.CANCELED || hook.StatusId === SKIPCASH_STATUS.FAILED || hook.StatusId === SKIPCASH_STATUS.REJECTED) {
    await failPendingPayment(hook.PaymentId);
    return NextResponse.json({ received: true, result: "failed" });
  }
  if (hook.StatusId !== SKIPCASH_STATUS.PAID) return NextResponse.json({ received: true, result: "ignored" });

  // The signed Custom1 carries our user id; it must belong to the payment we stored for this SkipCash id.
  const stored = await prisma.payment.findUnique({ where: { providerRef: hook.PaymentId }, select: { userId: true } });
  if (stored && hook.Custom1 && hook.Custom1 !== stored.userId) {
    console.error(`[skipcash] user mismatch for ${hook.PaymentId}`);
    return NextResponse.json({ received: true, result: "ignored" });
  }

  // Never credit on the webhook body alone: SkipCash is asked for this payment id and must say it is paid.
  // If it can't be reached we answer 503 so the delivery is retried, and the customer's wallet page re-checks too.
  const result = await verifyAndSettleSkipCash(hook.PaymentId);
  if (result === "unverified") return NextResponse.json({ error: "Could not verify with SkipCash, try again" }, { status: 503 });
  return NextResponse.json({ received: true, result });
}

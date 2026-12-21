import crypto from "node:crypto";
import { cardFromSkipCash, type CardInfo } from "./topup-audit";

/**
 * SkipCash (Qatar) hosted payment page — https://dev.skipcash.app
 *
 * Signing scheme (HMAC-SHA256, base64):
 *  - Create-payment request: the non-empty request fields are written as `Name=value` in the documented fixed
 *    order, joined with `,`, and signed with the account's KEY SECRET. The signature goes in the `Authorization`
 *    header; the body carries the same fields plus the KeyId.
 *  - Webhook: SkipCash signs `PaymentId, Amount, StatusId, TransactionId, Custom1, VisaId` the same way (non-empty
 *    fields only, fixed order) with the WEBHOOK KEY and sends the signature in the `Authorization` header.
 * All of the signing / verification helpers below are pure so they can be unit-tested with fixed vectors.
 */

export const SKIPCASH_PRODUCTION_URL = "https://api.skipcash.app";
export const SKIPCASH_SANDBOX_URL = "https://skipcashtest.azurewebsites.net";

/** SkipCash payment status ids reported by the webhook / status endpoint. */
export const SKIPCASH_STATUS = { NEW: 0, PENDING: 1, PAID: 2, CANCELED: 3, FAILED: 4, REJECTED: 5, REFUNDED: 6, PENDING_REFUND: 7, REFUND_FAILED: 8 } as const;

export function skipCashBaseUrl(env: Record<string, string | undefined>): string {
  const override = env.SKIPCASH_API_URL?.trim();
  if (override) return override.replace(/\/+$/, "");
  return /^(1|true|yes|on)$/i.test(env.SKIPCASH_SANDBOX?.trim() ?? "") ? SKIPCASH_SANDBOX_URL : SKIPCASH_PRODUCTION_URL;
}

/** Field order SkipCash signs for a create-payment request. */
export const CREATE_SIGNED_FIELDS = [
  "Uid", "KeyId", "Amount", "FirstName", "LastName", "Phone", "Email", "Street", "City", "State", "Country", "PostalCode", "TransactionId",
  "Custom1", "Custom2", "Custom3", "Custom4", "Custom5", "Custom6", "Custom7", "Custom8", "Custom9", "Custom10",
] as const;

/** Field order SkipCash signs for a webhook delivery. */
export const WEBHOOK_SIGNED_FIELDS = ["PaymentId", "Amount", "StatusId", "TransactionId", "Custom1", "VisaId"] as const;

type Fields = Record<string, string | number | null | undefined>;

/** `Name=value,Name=value` over the listed fields in order, skipping empty / missing ones. */
export function buildSignedString(fields: Fields, order: readonly string[]): string {
  const parts: string[] = [];
  for (const name of order) {
    const v = fields[name];
    if (v === null || v === undefined) continue;
    const s = String(v);
    if (s === "") continue;
    parts.push(`${name}=${s}`);
  }
  return parts.join(",");
}

export function hmacBase64(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data, "utf8").digest("base64");
}

export function signCreatePayment(fields: Fields, keySecret: string): string {
  return hmacBase64(buildSignedString(fields, CREATE_SIGNED_FIELDS), keySecret);
}

export function signWebhook(fields: Fields, webhookSecret: string): string {
  return hmacBase64(buildSignedString(fields, WEBHOOK_SIGNED_FIELDS), webhookSecret);
}

/** Constant-time check of a webhook's Authorization header against the signature of its payload fields. */
export function verifyWebhookSignature(fields: Fields, header: string | null | undefined, webhookSecret: string): boolean {
  if (!header || !webhookSecret) return false;
  const expected = Buffer.from(signWebhook(fields, webhookSecret), "base64");
  const given = Buffer.from(header.trim(), "base64");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** 1050 -> "10.50" (SkipCash amounts are decimal strings in QAR). */
export function minorToDecimal(minor: number): string {
  if (!Number.isInteger(minor) || minor < 0) throw new Error("Amount must be a non-negative integer of minor units");
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}

/** "10.5" / "10.50" / 10.5 -> 1050; null when it is not a plain decimal with at most 2 fraction digits. */
export function decimalToMinor(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
}

export type SkipCashCustomer = { firstName: string; lastName: string; phone: string; email: string };

/** Splits a display name into the first/last name SkipCash insists on. */
export function splitName(name: string | null | undefined, email: string): { firstName: string; lastName: string } {
  const cleaned = (name ?? "").trim().replace(/\s+/g, " ");
  const base = cleaned || email.split("@")[0] || "Customer";
  const [first, ...rest] = base.split(" ");
  return { firstName: first, lastName: rest.join(" ") || first };
}

export type SkipCashCreateInput = {
  uid: string;
  keyId: string;
  keySecret: string;
  /** Minor units (QAR) */
  amount: number;
  transactionId: string;
  customer: SkipCashCustomer;
  /** Our user id, echoed back (signed) in the webhook as Custom1 */
  custom1: string;
  returnUrl: string;
};

/** The JSON body plus the Authorization signature for POST /api/v1/payments. Pure. */
export function buildCreateRequest(i: SkipCashCreateInput): { body: Record<string, string>; authorization: string } {
  const signed: Record<string, string> = {
    Uid: i.uid,
    KeyId: i.keyId,
    Amount: minorToDecimal(i.amount),
    FirstName: i.customer.firstName,
    LastName: i.customer.lastName,
    Phone: i.customer.phone,
    Email: i.customer.email,
    TransactionId: i.transactionId,
    Custom1: i.custom1,
  };
  return { body: { ...signed, ReturnUrl: i.returnUrl }, authorization: signCreatePayment(signed, i.keySecret) };
}

/** Parsed webhook payload (SkipCash sends PascalCase keys; tolerate camelCase). */
export type SkipCashWebhook = { PaymentId: string; Amount: string; StatusId: number; TransactionId: string; Custom1: string; VisaId: string };

export function parseWebhookPayload(raw: unknown): SkipCashWebhook | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const pick = (k: string) => {
    const v = o[k] ?? o[k.charAt(0).toLowerCase() + k.slice(1)];
    return v === null || v === undefined ? "" : String(v);
  };
  const statusId = Number(pick("StatusId"));
  const PaymentId = pick("PaymentId");
  if (!PaymentId || !Number.isInteger(statusId)) return null;
  return { PaymentId, Amount: pick("Amount"), StatusId: statusId, TransactionId: pick("TransactionId"), Custom1: pick("Custom1"), VisaId: pick("VisaId") };
}

export function skipCashConfig(env: Record<string, string | undefined>) {
  return {
    baseUrl: skipCashBaseUrl(env),
    clientId: env.SKIPCASH_CLIENT_ID?.trim() ?? "",
    keyId: env.SKIPCASH_KEY_ID?.trim() ?? "",
    keySecret: env.SKIPCASH_KEY_SECRET?.trim() ?? "",
    webhookSecret: env.SKIPCASH_WEBHOOK_SECRET?.trim() ?? "",
  };
}

/** Creates the hosted payment page. Returns SkipCash's payment id and the URL to send the customer to. */
export async function createSkipCashPayment(input: Omit<SkipCashCreateInput, "keyId" | "keySecret">, env: Record<string, string | undefined> = process.env): Promise<{ paymentId: string; payUrl: string }> {
  const cfg = skipCashConfig(env);
  const { body, authorization } = buildCreateRequest({ ...input, keyId: cfg.keyId, keySecret: cfg.keySecret });
  const res = await fetch(`${cfg.baseUrl}/api/v1/payments`, {
    method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { returnCode?: number; errorMessage?: string; resultObj?: { id?: string; payUrl?: string } };
  const id = json.resultObj?.id;
  const payUrl = json.resultObj?.payUrl;
  if (!res.ok || !id || !payUrl) throw new Error(json.errorMessage || `SkipCash error ${res.status}`);
  return { paymentId: id, payUrl };
}

/** Server-to-server status lookup (Authorization = client id). Null when SkipCash can't be reached or answers oddly. */
export async function fetchSkipCashPayment(paymentId: string, env: Record<string, string | undefined> = process.env): Promise<{ statusId: number; amount: number | null; card: CardInfo } | null> {
  const cfg = skipCashConfig(env);
  try {
    const res = await fetch(`${cfg.baseUrl}/api/v1/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: cfg.clientId }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { resultObj?: { statusId?: number; amount?: string | number } & Record<string, unknown> };
    const statusId = Number(json.resultObj?.statusId);
    if (!Number.isInteger(statusId)) return null;
    return { statusId, amount: decimalToMinor(json.resultObj?.amount), card: cardFromSkipCash(json.resultObj) };
  } catch {
    return null;
  }
}

export type RemoteOutcome = "paid" | "failed" | "pending" | "unverified";

/** What SkipCash's own answer for a payment id means for us. A null answer (unreachable, odd reply) is never treated as paid. */
export function classifyRemote(remote: { statusId: number } | null): RemoteOutcome {
  if (!remote) return "unverified";
  if (remote.statusId === SKIPCASH_STATUS.PAID) return "paid";
  if (remote.statusId === SKIPCASH_STATUS.CANCELED || remote.statusId === SKIPCASH_STATUS.FAILED || remote.statusId === SKIPCASH_STATUS.REJECTED) return "failed";
  return "pending";
}

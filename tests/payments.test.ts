import { describe, expect, it } from "vitest";
import { signStripePayload, verifyStripeSignature } from "@/lib/stripe-sig";
import { sniffImage } from "@/lib/image-sniff";
import { availableGateways, onlineAmountError, parseGatewayReference, MIN_ONLINE_PAYMENT } from "@/lib/gateways";
import { decidePaymentCredit } from "@/lib/payment-decision";
import { buildSignedString, signCreatePayment, signWebhook, verifyWebhookSignature, minorToDecimal, decimalToMinor, skipCashBaseUrl, parseWebhookPayload, buildCreateRequest, splitName } from "@/lib/skipcash";
import crypto from "node:crypto";

describe("Stripe webhook signatures", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_1" } } });

  it("accepts a valid, fresh signature", () => {
    expect(verifyStripeSignature(body, signStripePayload(body, secret), secret)).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets and replays outside the tolerance", () => {
    const header = signStripePayload(body, secret);
    expect(verifyStripeSignature(body + " ", header, secret)).toBe(false);
    expect(verifyStripeSignature(body, header, "whsec_other")).toBe(false);
    const old = signStripePayload(body, secret, Math.floor(Date.now() / 1000) - 3600);
    expect(verifyStripeSignature(body, old, secret)).toBe(false);
    expect(verifyStripeSignature(body, null, secret)).toBe(false);
    expect(verifyStripeSignature(body, "t=abc,v1=zz", secret)).toBe(false);
  });

  it("accepts any matching v1 when several are present (secret rotation)", () => {
    const good = signStripePayload(body, secret);
    const t = good.split(",")[0];
    expect(verifyStripeSignature(body, `${t},v1=${"0".repeat(64)},${good.split(",")[1]}`, secret)).toBe(true);
  });
});

describe("receipt image sniffing", () => {
  it("detects real image signatures only", () => {
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImage(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
  });
});

import { signV4, encodeS3Path, amzDate } from "@/lib/s3-sign";

describe("S3 SigV4", () => {
  it("matches the AWS documented GET-object example", () => {
    const r = signV4({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      headers: { range: "bytes=0-9", "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "x-amz-date": "20130524T000000Z" },
      payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    });
    expect(r.signature).toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    expect(r.signedHeaders).toBe("host;range;x-amz-content-sha256;x-amz-date");
  });
  it("encodes keys and dates", () => {
    expect(encodeS3Path("mc/backups/a b(1).tar.gz")).toBe("mc/backups/a%20b%281%29.tar.gz");
    expect(amzDate(new Date("2026-12-14T08:09:10.123Z"))).toBe("20261214T080910Z");
  });
});

describe("availableGateways", () => {
  const stripe = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" };
  const skip = { SKIPCASH_CLIENT_ID: "c", SKIPCASH_KEY_ID: "k", SKIPCASH_KEY_SECRET: "s", SKIPCASH_WEBHOOK_SECRET: "w" };
  it("is empty without keys", () => {
    expect(availableGateways({})).toEqual([]);
    expect(availableGateways({ STRIPE_SECRET_KEY: "sk", SKIPCASH_CLIENT_ID: "c" })).toEqual([]);
    expect(availableGateways({ ...stripe, STRIPE_WEBHOOK_SECRET: "   " })).toEqual([]);
  });
  it("lists only configured gateways", () => {
    expect(availableGateways(stripe)).toEqual(["STRIPE"]);
    expect(availableGateways(skip)).toEqual(["SKIPCASH"]);
    expect(availableGateways({ ...stripe, ...skip })).toEqual(["STRIPE", "SKIPCASH"]);
  });
});

describe("online amount rules", () => {
  const fmt = (m: number, c: string) => `${m / 100} ${c}`;
  const base = { min: 500, maxOrder: null, maxWalletCap: null, balance: 0, currency: "QAR", format: fmt };
  it("enforces a 10 QAR floor even when the configured minimum is lower", () => {
    expect(MIN_ONLINE_PAYMENT).toBe(1000);
    expect(onlineAmountError(999, base)).toMatch(/Minimum/);
    expect(onlineAmountError(1000, base)).toBeNull();
  });
  it("applies max order, wallet cap and rejects non-integers", () => {
    expect(onlineAmountError(5001, { ...base, maxOrder: 5000 })).toMatch(/at most/);
    expect(onlineAmountError(2000, { ...base, maxWalletCap: 10000, balance: 9000 })).toMatch(/hold at most/);
    expect(onlineAmountError(10.5, base)).not.toBeNull();
    expect(onlineAmountError(0, base)).not.toBeNull();
  });
});

describe("SkipCash signing", () => {
  const secret = "test-secret";
  it("builds the signed string in the documented order, skipping empty fields", () => {
    expect(buildSignedString({ Custom1: "u1", PaymentId: "p1", Amount: "10.00", StatusId: 2, TransactionId: "", VisaId: null }, ["PaymentId", "Amount", "StatusId", "TransactionId", "Custom1", "VisaId"]))
      .toBe("PaymentId=p1,Amount=10.00,StatusId=2,Custom1=u1");
  });
  it("matches fixed HMAC-SHA256 base64 vectors", () => {
    const fields = { Uid: "u-1", KeyId: "k-1", Amount: "10.00", FirstName: "A", LastName: "B", Phone: "123", Email: "a@b.co", TransactionId: "t1" };
    const expectedString = "Uid=u-1,KeyId=k-1,Amount=10.00,FirstName=A,LastName=B,Phone=123,Email=a@b.co,TransactionId=t1";
    expect(buildSignedString(fields, ["Uid", "KeyId", "Amount", "FirstName", "LastName", "Phone", "Email", "Street", "City", "State", "Country", "PostalCode", "TransactionId"])).toBe(expectedString);
    expect(signCreatePayment(fields, secret)).toBe(crypto.createHmac("sha256", secret).update(expectedString).digest("base64"));
    // RFC 4231-style sanity vector for the primitive itself
    expect(crypto.createHmac("sha256", "key").update("The quick brown fox jumps over the lazy dog").digest("hex")).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });
  const hook = { PaymentId: "pay-1", Amount: "25.00", StatusId: 2, TransactionId: "wt_1", Custom1: "user-1", VisaId: "" };
  it("verifies a correctly signed webhook and rejects tampering", () => {
    const sig = signWebhook(hook, "whk");
    expect(verifyWebhookSignature(hook, sig, "whk")).toBe(true);
    expect(verifyWebhookSignature({ ...hook, Amount: "2500.00" }, sig, "whk")).toBe(false);
    expect(verifyWebhookSignature({ ...hook, StatusId: 3 }, sig, "whk")).toBe(false);
    expect(verifyWebhookSignature(hook, sig, "other")).toBe(false);
    expect(verifyWebhookSignature(hook, null, "whk")).toBe(false);
    expect(verifyWebhookSignature(hook, "", "whk")).toBe(false);
    expect(verifyWebhookSignature(hook, "not-base64!!", "whk")).toBe(false);
  });
  it("converts amounts exactly", () => {
    expect(minorToDecimal(1000)).toBe("10.00");
    expect(minorToDecimal(1005)).toBe("10.05");
    expect(minorToDecimal(5)).toBe("0.05");
    expect(decimalToMinor("10.5")).toBe(1050);
    expect(decimalToMinor("10.00")).toBe(1000);
    expect(decimalToMinor("10.001")).toBeNull();
    expect(decimalToMinor("abc")).toBeNull();
    expect(decimalToMinor(undefined)).toBeNull();
  });
  it("parses webhook payloads and picks the API base", () => {
    expect(parseWebhookPayload({ PaymentId: "p", Amount: "1.00", StatusId: "2", Custom1: "u" })).toMatchObject({ PaymentId: "p", StatusId: 2, Custom1: "u", VisaId: "" });
    expect(parseWebhookPayload({ Amount: "1.00" })).toBeNull();
    expect(parseWebhookPayload(null)).toBeNull();
    expect(skipCashBaseUrl({})).toBe("https://api.skipcash.app");
    expect(skipCashBaseUrl({ SKIPCASH_SANDBOX: "1" })).toBe("https://skipcashtest.azurewebsites.net");
    expect(skipCashBaseUrl({ SKIPCASH_API_URL: "https://x.test/" })).toBe("https://x.test");
  });
  it("builds a create request whose signature covers the body fields", () => {
    const { body, authorization } = buildCreateRequest({ uid: "u", keyId: "k", keySecret: "s", amount: 2550, transactionId: "t", customer: { firstName: "A", lastName: "B", phone: "1", email: "a@b.co" }, custom1: "user", returnUrl: "https://x/r" });
    expect(body.Amount).toBe("25.50");
    expect(authorization).toBe(signCreatePayment(body, "s"));
    expect(splitName("Jane Q Doe", "j@x.co")).toEqual({ firstName: "Jane", lastName: "Q Doe" });
    expect(splitName(null, "bob@x.co")).toEqual({ firstName: "bob", lastName: "bob" });
  });
});

describe("payment credit decision (webhook idempotency)", () => {
  const pending = { provider: "SKIPCASH", status: "PENDING", amount: 5000, currency: "QAR" };
  const paidReport = { provider: "SKIPCASH", paid: true, amount: 5000, currency: null };
  it("credits a pending payment whose verified amount matches", () => {
    expect(decidePaymentCredit(pending, paidReport)).toEqual({ action: "credit" });
    expect(decidePaymentCredit({ ...pending, provider: "STRIPE" }, { provider: "STRIPE", paid: true, amount: 5000, currency: "qar" })).toEqual({ action: "credit" });
  });
  it("treats a repeated delivery as a duplicate", () => {
    expect(decidePaymentCredit({ ...pending, status: "PAID" }, paidReport)).toEqual({ action: "duplicate" });
  });
  it("ignores unknown, unpaid, failed or cross-provider payments", () => {
    expect(decidePaymentCredit(null, paidReport)).toMatchObject({ action: "ignore", reason: "unknown-payment" });
    expect(decidePaymentCredit(pending, { ...paidReport, paid: false })).toMatchObject({ reason: "not-paid" });
    expect(decidePaymentCredit({ ...pending, status: "FAILED" }, paidReport)).toMatchObject({ reason: "not-pending" });
    expect(decidePaymentCredit(pending, { ...paidReport, provider: "STRIPE" })).toMatchObject({ reason: "provider-mismatch" });
  });
  it("never credits when money or currency disagree", () => {
    expect(decidePaymentCredit(pending, { ...paidReport, amount: 50000 })).toEqual({ action: "fail", reason: "amount-mismatch" });
    expect(decidePaymentCredit(pending, { ...paidReport, amount: null })).toEqual({ action: "fail", reason: "amount-mismatch" });
    expect(decidePaymentCredit(pending, { ...paidReport, currency: "USD" })).toEqual({ action: "fail", reason: "currency-mismatch" });
    expect(decidePaymentCredit({ ...pending, currency: "USD" }, paidReport)).toEqual({ action: "fail", reason: "currency-not-qar" });
  });
});

describe("gateway references", () => {
  it("parses provider-prefixed and legacy Stripe references", () => {
    expect(parseGatewayReference("SKIPCASH:abc")).toEqual({ provider: "SKIPCASH", ref: "abc" });
    expect(parseGatewayReference("STRIPE:cs_test_1")).toEqual({ provider: "STRIPE", ref: "cs_test_1" });
    expect(parseGatewayReference("cs_live_9")).toEqual({ provider: "STRIPE", ref: "cs_live_9" });
    expect(parseGatewayReference("ticket#4")).toBeNull();
    expect(parseGatewayReference(null)).toBeNull();
  });
});

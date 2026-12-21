import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cardFromSkipCash, cardFromStripeCharge, extractLast4, isValidLast4, matchesTopupSearch, maskedCardLabel, normalizeBrand, parseTopupSearch, validateManualReference, type TopupRow } from "@/lib/topup-audit";

type Pay = Record<string, unknown> & { id: string; providerRef: string; userId: string; amount: number; creditStatus: string; provider: string; walletTxId?: string | null; paidAt?: Date | null };
const db = vi.hoisted(() => ({ payments: [] as Pay[], wallet: 0, walletTxs: [] as Record<string, unknown>[], audits: [] as Record<string, unknown>[], role: "ADMIN", cap: null as number | null }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "admin1", role: db.role }) }));
vi.mock("@/lib/audit", () => ({
  audit: async (actorId: string, action: string, target: unknown, details: unknown) => {
    db.audits.push({ actorId, action, target, details });
  },
}));
vi.mock("@/lib/prisma", () => {
  const tx = {
    payment: {
      findUnique: async ({ where }: { where: { id?: string; providerRef?: string } }) => db.payments.find((p) => (where.id ? p.id === where.id : p.providerRef === where.providerRef)) ?? null,
      updateMany: async ({ where, data }: { where: { id: string; creditStatus: string }; data: Record<string, unknown> }) => {
        const p = db.payments.find((x) => x.id === where.id && x.creditStatus === where.creditStatus);
        if (!p) return { count: 0 };
        Object.assign(p, data);
        return { count: 1 };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(db.payments.find((x) => x.id === where.id)!, data),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const p = { id: `p${db.payments.length + 1}`, ...data } as Pay;
        db.payments.push(p);
        return p;
      },
    },
    user: {
      update: async ({ data }: { data: { walletBalance: { increment: number } } }) => {
        db.wallet += data.walletBalance.increment;
      },
      findUniqueOrThrow: async () => ({ id: "u1", walletBalance: db.wallet, maxOrderAmount: null, maxWalletCap: db.cap }),
    },
    siteSettings: { findUnique: async () => ({ id: "default", currency: "QAR", maxOrderAmount: null, maxWalletCap: null }) },
    walletTransaction: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const t = { id: `w${db.walletTxs.length + 1}`, ...data };
        db.walletTxs.push(t);
        return t;
      },
      update: async () => ({}),
    },
  };
  return {
    prisma: {
      ...tx,
      user: { ...tx.user, findFirst: async () => ({ id: "u1" }) },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

import { creditUncreditedPaymentAction, logManualTopupAction } from "@/actions/admin/topups";

beforeEach(() => {
  db.payments = [{ id: "p0", provider: "STRIPE", providerRef: "cs_1", userId: "u1", amount: 5000, currency: "QAR", status: "FAILED", creditStatus: "PAID_UNCREDITED", reportedAmount: 5000, walletTxId: null }];
  db.wallet = 0;
  db.walletTxs = [];
  db.audits = [];
  db.role = "ADMIN";
  db.cap = null;
});

describe("last4 validation and extraction (PCI-safe)", () => {
  it("validates exactly four digits", () => {
    expect(isValidLast4("1234")).toBe(true);
    for (const bad of ["123", "12345", "abcd", "4111111111111111", "", null, 1234]) expect(isValidLast4(bad)).toBe(false);
  });
  it("extracts only the last four digits from masked or full numbers", () => {
    expect(extractLast4("•••• 1234")).toBe("1234");
    expect(extractLast4("**** **** **** 9876")).toBe("9876");
    expect(extractLast4("4111111111111111")).toBe("1111");
    expect(extractLast4("12")).toBeNull();
    expect(extractLast4("abcd")).toBeNull();
    expect(extractLast4(undefined)).toBeNull();
  });
  it("reads card details from Stripe charges and SkipCash payloads, storing nothing else", () => {
    expect(cardFromStripeCharge({ payment_method_details: { card: { last4: "4242", brand: "visa", number: "4242424242424242" } } })).toEqual({ last4: "4242", brand: "visa" });
    expect(cardFromStripeCharge({ payment_method_details: { type: "link" } })).toEqual({ last4: null, brand: null });
    expect(cardFromStripeCharge(null)).toEqual({ last4: null, brand: null });
    expect(cardFromSkipCash({ CardNumber: "5555 55** **** 4444", CardType: "MasterCard" })).toEqual({ last4: "4444", brand: "mastercard" });
    expect(cardFromSkipCash({})).toEqual({ last4: null, brand: null });
    expect(normalizeBrand("American Express")).toBe("amex");
    expect(maskedCardLabel("1234", "visa")).toBe("Visa •••• 1234");
    expect(maskedCardLabel(null, null)).toBe("—");
  });
});

describe("search filter logic", () => {
  const rows: TopupRow[] = [
    { providerRef: "cs_AAA", amount: 5000, cardLast4: "1234", creditStatus: "PAID_CREDITED", user: { email: "sara@example.com", name: "Sara" } },
    { providerRef: "pay_BBB", amount: 2550, cardLast4: "9999", creditStatus: "PAID_UNCREDITED", user: { email: "omar@example.com", name: null } },
  ];
  const find = (q: string, f: "all" | "uncredited" = "all") => rows.filter((r) => matchesTopupSearch(r, q, f)).map((r) => r.providerRef);
  it("accepts '•••• 1234' and '1234'", () => {
    expect(parseTopupSearch("•••• 1234").last4).toBe("1234");
    expect(find("•••• 1234")).toEqual(["cs_AAA"]);
    expect(find("1234")).toEqual(["cs_AAA"]);
  });
  it("matches email, username, QAR amount and reference", () => {
    expect(find("OMAR@")).toEqual(["pay_BBB"]);
    expect(find("sara")).toEqual(["cs_AAA"]);
    expect(find("25.50")).toEqual(["pay_BBB"]);
    expect(find("50")).toEqual(["cs_AAA"]);
    expect(find("pay_bbb")).toEqual(["pay_BBB"]);
  });
  it("the 'Paid — Wallet Not Credited' filter only keeps PAID_UNCREDITED", () => {
    expect(find("", "uncredited")).toEqual(["pay_BBB"]);
    expect(find("1234", "uncredited")).toEqual([]);
  });
});

describe("credit uncredited payment is idempotent", () => {
  it("credits once, a second attempt is a no-op error", async () => {
    const first = await creditUncreditedPaymentAction("p0", "checked in Stripe");
    expect(first.ok).toBe(true);
    expect(db.wallet).toBe(5000);
    expect(db.payments[0]).toMatchObject({ creditStatus: "PAID_CREDITED", status: "PAID", walletTxId: "w1", creditedByAdminId: "admin1", adminNote: "checked in Stripe" });
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0]).toMatchObject({ action: "wallet.topup_audit_credit", actorId: "admin1" });
    const second = await creditUncreditedPaymentAction("p0");
    expect(second.ok).toBe(false);
    expect(db.wallet).toBe(5000);
    expect(db.walletTxs).toHaveLength(1);
  });
  it("rejects a note holding a card number (any separators or digit script) and stores nothing", async () => {
    for (const note of ["card 4111 1111 1111 1111", "4111.1111.1111.1111", "٤١١١١١١١١١١١١١١١١"]) {
      const r = await creditUncreditedPaymentAction("p0", note);
      expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/card number or long digit sequence/) });
    }
    expect(db.wallet).toBe(0);
    expect(db.payments[0].creditStatus).toBe("PAID_UNCREDITED");
    expect(db.audits).toHaveLength(0);
  });
  it("strips control characters from the stored note", async () => {
    await creditUncreditedPaymentAction("p0", "checked\u0000 in\nStripe\u0007");
    expect(db.payments[0].adminNote).toBe("checked  in Stripe");
    expect(db.audits[0].details).toMatchObject({ note: "checked  in Stripe" });
  });
  it("refuses a gateway-mismatch row with no recorded reported amount (verify, then use the manual log)", async () => {
    db.payments[0].reportedAmount = null;
    expect((await creditUncreditedPaymentAction("p0")).ok).toBe(false);
    expect(db.wallet).toBe(0);
  });
  it("refuses payments that are not PAID_UNCREDITED and honours the wallet cap", async () => {
    db.payments[0].creditStatus = "PENDING";
    expect((await creditUncreditedPaymentAction("p0")).ok).toBe(false);
    db.payments[0].creditStatus = "PAID_UNCREDITED";
    db.cap = 1000;
    expect((await creditUncreditedPaymentAction("p0")).ok).toBe(false);
  });
});

describe("manual top-up log", () => {
  const input = { userEmail: "sara@example.com", amountMajor: 25, cardLast4: "4242", reference: "RCPT-1001" };
  it("creates a MANUAL payment and credits exactly once per reference", async () => {
    expect((await logManualTopupAction(input)).ok).toBe(true);
    expect(db.wallet).toBe(2500);
    expect(db.payments.find((p) => p.source === "MANUAL")).toMatchObject({ provider: "MANUAL", cardLast4: "4242", creditStatus: "PAID_CREDITED", amount: 2500 });
    expect((await logManualTopupAction(input)).ok).toBe(false);
    expect(db.wallet).toBe(2500);
  });
  it("rejects full card numbers, bad references and over-cap credits", async () => {
    expect((await logManualTopupAction({ ...input, cardLast4: "4242424242424242" })).ok).toBe(false);
    expect((await logManualTopupAction({ ...input, cardLast4: "12" })).ok).toBe(false);
    expect((await logManualTopupAction({ ...input, reference: "ab" })).ok).toBe(false);
    db.cap = 1000;
    expect((await logManualTopupAction(input)).ok).toBe(false);
    expect(db.wallet).toBe(0);
    expect(validateManualReference(" RCPT-1 ")).toBe("RCPT-1");
  });
  it("explains a refused long digit run instead of the length message", async () => {
    const r = await logManualTopupAction({ ...input, reference: "RCPT 4111 1111 1111 1111" });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/card number or long digit sequence/) });
    expect((await logManualTopupAction({ ...input, reference: "ab" })) as { error: string }).toMatchObject({ error: expect.stringMatching(/4 to 80/) });
  });
});

describe("staff never mint wallet money", () => {
  it("returns a 403 failure for both actions and changes nothing", async () => {
    db.role = "STAFF";
    const a = await creditUncreditedPaymentAction("p0");
    const b = await logManualTopupAction({ userEmail: "sara@example.com", amountMajor: 25, cardLast4: "4242", reference: "RCPT-2002" });
    for (const r of [a, b]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/403|forbidden|permission|allowed/i);
    }
    expect(db.wallet).toBe(0);
    expect(db.payments).toHaveLength(1);
  });
  it("the page is admin-only in middleware", () => {
    expect(readFileSync(join(process.cwd(), "src/middleware.ts"), "utf8")).toMatch(/ADMIN_ONLY = \[[^\]]*"\/admin\/topups"/);
  });
});

describe("payment card audit migration", () => {
  const sql = join(process.cwd(), "prisma/migrations/20261228000000_payment_card_audit/migration.sql");
  it("exists, is additive and keeps last4 PCI-safe", () => {
    expect(existsSync(sql)).toBe(true);
    const text = readFileSync(sql, "utf8");
    expect(text).not.toMatch(/DROP\s+(TABLE|COLUMN)|TRUNCATE|DELETE\s+FROM|RENAME/i);
    expect(text).toMatch(/ADD COLUMN "cardLast4"/);
    expect(text).toMatch(/\[0-9\]\{4\}/);
    expect(text).toMatch(/CREATE INDEX "Payment_cardLast4_idx"/);
    expect(text).toMatch(/PAID_UNCREDITED/);
  });
});

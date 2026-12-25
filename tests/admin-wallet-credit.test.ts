import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n-dict";

const m = vi.hoisted(() => {
  const tx: Record<string, any> = { user: { findUniqueOrThrow: vi.fn() }, walletTransaction: { findFirst: vi.fn() } }; // eslint-disable-line @typescript-eslint/no-explicit-any -- mock surface
  const prisma: Record<string, any> = { user: { findUnique: vi.fn(), findMany: vi.fn() } }; // eslint-disable-line @typescript-eslint/no-explicit-any -- mock surface
  return {
    tx,
    prisma,
    requireAdmin: vi.fn(),
    adjustWallet: vi.fn(),
    serializableTx: vi.fn(),
    audit: vi.fn(async () => undefined),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireAdmin: m.requireAdmin }));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", maxOrderAmount: null, maxWalletCap: 50_000 }) }));
vi.mock("@/lib/wallet", async (orig) => ({ ...(await orig<typeof import("@/lib/wallet")>()), adjustWallet: m.adjustWallet }));
vi.mock("@/lib/wallet-tx", () => ({ serializableTx: m.serializableTx }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { adminCreditWalletAction, adminFindWalletUsersAction } from "@/actions/admin/wallet-credit";
import { InsufficientFundsError } from "@/lib/wallet";
import { ledgerTotals, MAX_ADMIN_WALLET_MINOR, MAX_WALLET_MOVE_MINOR, parseAmountMinor } from "@/lib/wallet-transfer";

const target = (o: Record<string, unknown> = {}) => ({ id: "c1", email: "cust@example.com", maxOrderAmount: null, maxWalletCap: null, walletBalance: 0, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ id: "admin1", role: "ADMIN" });
  m.prisma.user.findUnique.mockResolvedValue(target());
  m.serializableTx.mockImplementation(async (fn: (t: unknown) => unknown) => fn(m.tx));
  m.adjustWallet.mockImplementation(async (_tx: unknown, i: { amount: number }) => ({ balanceAfter: 5000 + i.amount }));
  m.tx.user.findUniqueOrThrow.mockResolvedValue(target());
  m.tx.walletTransaction.findFirst.mockResolvedValue(null);
});

describe("adminCreditWalletAction", () => {
  it("credits by email with no top-up request, through adjustWallet in a serializable tx, and audits it", async () => {
    const r = await adminCreditWalletAction({ email: " Cust@Example.com ", amountMajor: "25", direction: "credit", note: "Goodwill for ticket #104" });
    expect(r.ok).toBe(true);
    expect(m.prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "cust@example.com" } }));
    expect(m.serializableTx).toHaveBeenCalledTimes(1);
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ userId: "c1", amount: 2500, type: "ADMIN_ADJUSTMENT", actorId: "admin1", note: "Goodwill for ticket #104" }));
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", { type: "user", id: "c1" }, expect.objectContaining({ amount: 2500, note: "Goodwill for ticket #104" }), m.tx);
    expect(r.ok && r.data).toMatchObject({ email: "cust@example.com", amount: 2500, balanceAfter: 7500, direction: "credit" });
  });

  it("deducts with a negative amount and the debit audit action", async () => {
    await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 10, direction: "debit", note: "chargeback" });
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ amount: -1000 }));
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_debit", expect.anything(), expect.anything(), m.tx);
  });

  it("is ADMIN only: a non-admin is refused before any lookup or wallet change", async () => {
    m.requireAdmin.mockRejectedValue(new Error("403 Forbidden"));
    const r = await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 10, note: "x" });
    expect(r.ok).toBe(false);
    expect(m.prisma.user.findUnique).not.toHaveBeenCalled();
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("the customer lookup is ADMIN only too", async () => {
    m.requireAdmin.mockRejectedValue(new Error("403 Forbidden"));
    expect((await adminFindWalletUsersAction("cust")).ok).toBe(false);
    expect(m.prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("requires a reason, a positive amount and an existing account", async () => {
    expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 10, note: "" })).ok).toBe(false);
    expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 0, note: "x" })).ok).toBe(false);
    m.prisma.user.findUnique.mockResolvedValueOnce(null);
    expect(await adminCreditWalletAction({ email: "ghost@example.com", amountMajor: 5, note: "x" })).toEqual({ ok: false, error: "No account uses that email." });
    expect(m.adjustWallet).not.toHaveBeenCalled();
  });

  it("refuses to deduct more than the balance", async () => {
    m.adjustWallet.mockRejectedValueOnce(new InsufficientFundsError());
    expect(await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 999, direction: "debit", note: "x" })).toEqual({ ok: false, error: "Cannot deduct more than the customer's current balance." });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("credits over the configured wallet cap (admin bypass) and records overCap in the audit", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(target({ walletBalance: 49_500 }));
    const r = await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 10_000, note: "big top-up" });
    expect(r.ok).toBe(true);
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ amount: 1_000_000, type: "ADMIN_ADJUSTMENT", reference: "ADMIN-DIRECT" }));
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", { type: "user", id: "c1" }, expect.objectContaining({ overCap: true, cap: 50_000 }), m.tx);
  });

  it("a per-user cap is bypassed too", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(target({ maxWalletCap: 100, walletBalance: 90 }));
    expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 5, note: "x" })).ok).toBe(true);
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", expect.anything(), expect.objectContaining({ overCap: true, cap: 100 }), m.tx);
  });

  it("a credit inside the cap carries no overCap flag", async () => {
    await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 5, note: "x" });
    expect((m.audit.mock.calls[0] as unknown[] | undefined)?.[3]).not.toHaveProperty("overCap");
  });

  it("refuses a credit past the absolute ceiling with no wallet change", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(target({ walletBalance: MAX_ADMIN_WALLET_MINOR - 99 }));
    const r = await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 1, note: "x" });
    expect(r.ok).toBe(false);
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("allows landing exactly on the ceiling, and the ceiling is below int4", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(target({ walletBalance: MAX_ADMIN_WALLET_MINOR - 100 }));
    expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 1, note: "x" })).ok).toBe(true);
    expect(MAX_ADMIN_WALLET_MINOR).toBeLessThan(2_147_483_647);
  });

  it("refuses an identical change repeated within seconds (double submit) with no write", async () => {
    m.tx.walletTransaction.findFirst.mockResolvedValueOnce({ id: "t0" });
    const r = await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 5, note: "x" });
    expect(r).toEqual({ ok: false, error: "This looks like a duplicate submission, wait a few seconds." });
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("duplicate guard query: signed amount, note, actor, reference, 5s window, once, before adjustWallet", async () => {
    vi.useFakeTimers();
    try {
      const now = new Date("2026-06-01T12:00:00.000Z").getTime();
      vi.setSystemTime(now);
      await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 12.5, direction: "credit", note: "n1" });
      await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 5, direction: "debit", note: "n2" });
      const calls = m.tx.walletTransaction.findFirst.mock.calls;
      expect(calls).toHaveLength(2);
      const w = (amount: number, note: string) => ({ where: { userId: "c1", actorId: "admin1", reference: "ADMIN-DIRECT", amount, note, createdAt: { gte: new Date(now - 5000) } }, select: { id: true } });
      expect(calls[0]?.[0]).toEqual(w(1250, "n1"));
      expect(calls[1]?.[0]).toEqual(w(-500, "n2"));
      expect(m.tx.walletTransaction.findFirst.mock.invocationCallOrder[0]).toBeLessThan(m.adjustWallet.mock.invocationCallOrder[0]!);
      vi.setSystemTime(now + 6000);
      await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 12.5, direction: "credit", note: "n1" });
      expect(m.tx.walletTransaction.findFirst.mock.calls[2]?.[0].where.createdAt.gte).toEqual(new Date(now + 1000));
    } finally {
      vi.useRealTimers();
    }
  });

  it("amount boundaries: zero, negative, NaN, fractional minor, above the admin max", async () => {
    for (const amountMajor of [0, -5, NaN, "abc", 0.001, 1.005, MAX_ADMIN_WALLET_MINOR / 100 + 1]) {
      expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor, note: "x" })).ok).toBe(false);
    }
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor: MAX_ADMIN_WALLET_MINOR / 100, note: "x" })).ok).toBe(true);
  });

  it("self-credit is allowed and audited with self:true", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce({ id: "admin1" });
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(target({ email: "admin@example.com" }));
    expect((await adminCreditWalletAction({ email: "admin@example.com", amountMajor: 100, note: "self" })).ok).toBe(true);
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", { type: "user", id: "admin1" }, expect.objectContaining({ self: true }), m.tx);
  });

  it("staff and customers are rejected with no DB writes", async () => {
    for (const role of ["STAFF", "USER"]) {
      m.requireAdmin.mockRejectedValue(new Error(`403 ${role}`));
      expect((await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 10, note: "x" })).ok).toBe(false);
    }
    expect(m.serializableTx).not.toHaveBeenCalled();
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });
});

describe("shared admin wallet core", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("both admin entry points use applyAdminWalletChange inside a serializable tx and requireAdmin", () => {
    for (const f of ["src/actions/admin/wallet-credit.ts", "src/actions/admin/users.ts"]) {
      const src = read(f);
      expect(src).toContain("applyAdminWalletChange");
      expect(src).toContain("serializableTx");
    }
    const users = read("src/actions/admin/users.ts");
    const fn = users.slice(users.indexOf("export async function adminAdjustWallet"), users.indexOf("export async function updateUserRoleAction"));
    expect(fn).toContain("requireAdmin()");
    expect(fn).not.toContain("prisma.$transaction");
    expect(fn).not.toContain("effectiveLimits");
  });

  it("only the two admin actions import the admin core and the ceiling constant; customer paths never do", () => {
    const callers = execSync("grep -rlE \"applyAdminWalletChange|MAX_ADMIN_WALLET_MINOR\" src", { encoding: "utf8" }).trim().split("\n").sort();
    expect(callers).toEqual(["src/actions/admin/users.ts", "src/actions/admin/wallet-credit.ts", "src/lib/admin-wallet.ts", "src/lib/wallet-transfer.ts"]);
  });

  it("the ADMIN-DIRECT literal lives only in the constant definition: customer paths never write that reference", () => {
    const files = execSync("grep -rl 'ADMIN-DIRECT' src || true", { encoding: "utf8" }).trim().split("\n").filter(Boolean);
    expect(files).toEqual(["src/lib/wallet-transfer.ts"]);
    const readers = execSync("grep -rlE 'ADMIN_DIRECT_REFERENCE|isAdminFreeCredit' src", { encoding: "utf8" }).trim().split("\n").sort();
    expect(readers).toEqual(["src/app/admin/page.tsx", "src/app/dashboard/(main)/wallet/page.tsx", "src/lib/admin-wallet.ts", "src/lib/wallet-transfer.ts"]);
  });

  it("int4 headroom: a wallet at the admin ceiling still takes two max customer credits", () => {
    // customer credits (transfers, gateway, bank top-up) have no admin ceiling, so the column must keep room for them
    expect(MAX_ADMIN_WALLET_MINOR + 2 * MAX_WALLET_MOVE_MINOR).toBeLessThanOrEqual(2_147_483_647);
  });

  it("customer transfers keep the 1,000,000 max per operation", () => {
    expect(parseAmountMinor(1_000_001).ok).toBe(false);
    expect(parseAmountMinor(1_000_000).ok).toBe(true);
  });
});

describe("wallet page for ADMIN", () => {
  const page = readFileSync("src/app/dashboard/(main)/wallet/page.tsx", "utf8");

  it("renders the free credit card only for ADMIN and hides every paid flow for ADMIN", () => {
    expect(page).toContain('const isAdmin = user.role === "ADMIN"');
    expect(page).toMatch(/isAdmin && <div[^>]*><WalletCreditCard[^>]*defaultEmail=\{user\.email\}/);
    expect(page).toMatch(/\{!isAdmin && \(\s*<div className="mt-5">\s*<WalletTopUpButton/);
    expect(page).toContain("{(!isAdmin || hasPendingTopup) && (");
    expect(page).toContain('r.status === "PENDING"');
    expect(page).toContain('cn("grid gap-4", !isAdmin && "lg:grid-cols-[3fr_2fr]")');
  });

  it("labels free admin credits in the ledger", () => {
    expect(page).toContain('tr("wallet.adminCredit")');
    expect(translate("en", "wallet.adminCredit")).toBe("Admin credit (free)");
  });
});

describe("revenue integrity", () => {
  it("free admin credits are not deposits, ledger totals or revenue", () => {
    expect(ledgerTotals([{ type: "ADMIN_ADJUSTMENT", amount: 500_000, reference: "ADMIN-DIRECT" }, { type: "DEPOSIT", amount: 1000 }, { type: "ADMIN_ADJUSTMENT", amount: 200, reference: null }])).toEqual({ deposits: 1200, spent: 0 });
    expect(readFileSync("src/app/admin/page.tsx", "utf8")).toContain("ADMIN_DIRECT_REFERENCE");
  });
});

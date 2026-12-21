import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const tx: Record<string, any> = { user: { findUniqueOrThrow: vi.fn() } }; // eslint-disable-line @typescript-eslint/no-explicit-any -- mock surface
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
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", maxOrderAmount: null, maxWalletCap: null }) }));
vi.mock("@/lib/wallet", async (orig) => ({ ...(await orig<typeof import("@/lib/wallet")>()), adjustWallet: m.adjustWallet }));
vi.mock("@/lib/wallet-tx", () => ({ serializableTx: m.serializableTx }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { adminCreditWalletAction, adminFindWalletUsersAction } from "@/actions/admin/wallet-credit";
import { InsufficientFundsError } from "@/lib/wallet";

const target = (o: Record<string, unknown> = {}) => ({ id: "c1", email: "cust@example.com", maxOrderAmount: null, maxWalletCap: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ id: "admin1", role: "ADMIN" });
  m.prisma.user.findUnique.mockResolvedValue(target());
  m.serializableTx.mockImplementation(async (fn: (t: unknown) => unknown) => fn(m.tx));
  m.adjustWallet.mockImplementation(async (_tx: unknown, i: { amount: number }) => ({ balanceAfter: 5000 + i.amount }));
  m.tx.user.findUniqueOrThrow.mockResolvedValue({ walletBalance: 0 });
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

  it("respects the customer's wallet cap when crediting", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce(target({ maxWalletCap: 5000 }));
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce({ walletBalance: 4500 });
    const r = await adminCreditWalletAction({ email: "cust@example.com", amountMajor: 10, note: "x" });
    expect(r.ok).toBe(false);
    expect(m.adjustWallet).not.toHaveBeenCalled();
  });
});

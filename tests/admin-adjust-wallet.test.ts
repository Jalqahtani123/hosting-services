import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const tx: Record<string, any> = { user: { findUniqueOrThrow: vi.fn() }, walletTransaction: { findFirst: vi.fn() } }; // eslint-disable-line @typescript-eslint/no-explicit-any -- mock surface
  return { tx, requireAdmin: vi.fn(), adjustWallet: vi.fn(), serializableTx: vi.fn(), audit: vi.fn(async () => undefined) };
});

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/session", () => ({ requireAdmin: m.requireAdmin }));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", maxOrderAmount: null, maxWalletCap: 50_000 }) }));
vi.mock("@/lib/wallet", async (orig) => ({ ...(await orig<typeof import("@/lib/wallet")>()), adjustWallet: m.adjustWallet }));
vi.mock("@/lib/wallet-tx", () => ({ serializableTx: m.serializableTx }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ requireAnyPermission: vi.fn(), rootAdminId: vi.fn(), assertAssignableRole: vi.fn(), ForbiddenError: class extends Error {}, normalizePermissions: vi.fn() }));
vi.mock("@/lib/user-dto", () => ({}));
vi.mock("@/lib/staff-input", () => ({}));
vi.mock("@/lib/staff-server-access", () => ({}));
vi.mock("@/lib/request-origin", () => ({}));
vi.mock("@/lib/staff-preview", () => ({}));
vi.mock("@/lib/deletion-request", () => ({}));
vi.mock("@/lib/account-deletion-service", () => ({}));
vi.mock("@/lib/reset", () => ({}));
vi.mock("@/lib/mail", () => ({}));
vi.mock("@/lib/account-deletion", () => ({}));
vi.mock("@/lib/servers", () => ({}));

import { adminAdjustWallet } from "@/actions/admin/users";
import { InsufficientFundsError } from "@/lib/wallet";
import { MAX_ADMIN_WALLET_MINOR } from "@/lib/wallet-transfer";

const user = (o: Record<string, unknown> = {}) => ({ email: "cust@example.com", maxOrderAmount: null, maxWalletCap: null, walletBalance: 0, ...o });
const adjust = (amount: number, direction: "credit" | "debit" = "credit", note = "reason", id = "c1") => adminAdjustWallet(id, amount, direction, note);

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ id: "admin1", role: "ADMIN" });
  m.serializableTx.mockImplementation(async (fn: (t: unknown) => unknown) => fn(m.tx));
  m.adjustWallet.mockImplementation(async (_tx: unknown, i: { amount: number }) => ({ balanceAfter: 1000 + i.amount }));
  m.tx.user.findUniqueOrThrow.mockResolvedValue(user());
  m.tx.walletTransaction.findFirst.mockResolvedValue(null);
});

describe("adminAdjustWallet (user drawer)", () => {
  it("credits through the shared core in a serializable tx with the right sign, type and reference", async () => {
    expect((await adjust(12.5)).ok).toBe(true);
    expect(m.serializableTx).toHaveBeenCalledTimes(1);
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ userId: "c1", amount: 1250, type: "ADMIN_ADJUSTMENT", reference: "ADMIN-DIRECT", actorId: "admin1" }));
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", { type: "user", id: "c1" }, expect.objectContaining({ amount: 1250 }), m.tx);
  });

  it("debits with a negative amount and the debit audit action", async () => {
    await adjust(5, "debit");
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ amount: -500, type: "ADMIN_ADJUSTMENT" }));
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_debit", expect.anything(), expect.anything(), m.tx);
  });

  it("bypasses the global cap and records overCap", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(user({ walletBalance: 49_000 }));
    expect((await adjust(1000)).ok).toBe(true);
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", expect.anything(), expect.objectContaining({ overCap: true, cap: 50_000 }), m.tx);
  });

  it("bypasses a per-user cap and records overCap", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(user({ maxWalletCap: 100, walletBalance: 90 }));
    expect((await adjust(5)).ok).toBe(true);
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", expect.anything(), expect.objectContaining({ overCap: true, cap: 100 }), m.tx);
  });

  it("marks self-credit with self:true", async () => {
    await adjust(5, "credit", "mine", "admin1");
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.admin_credit", { type: "user", id: "admin1" }, expect.objectContaining({ self: true }), m.tx);
  });

  it("refuses past the absolute ceiling, and accepts exactly the ceiling", async () => {
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(user({ walletBalance: MAX_ADMIN_WALLET_MINOR - 99 }));
    const r = await adjust(1);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("cannot hold more than");
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce(user({ walletBalance: MAX_ADMIN_WALLET_MINOR - 100 }));
    expect((await adjust(1)).ok).toBe(true);
  });

  it("insufficient funds on a debit gives a friendly error and no audit", async () => {
    m.adjustWallet.mockRejectedValueOnce(new InsufficientFundsError());
    expect(await adjust(999, "debit")).toEqual({ ok: false, error: "Cannot deduct more than the user's current balance" });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("refuses a duplicate submission with the friendly message and no write", async () => {
    m.tx.walletTransaction.findFirst.mockResolvedValueOnce({ id: "t0" });
    expect(await adjust(5)).toEqual({ ok: false, error: "This looks like a duplicate submission, wait a few seconds." });
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  describe("duplicate guard query", () => {
    const NOW = new Date("2026-06-01T12:00:00.000Z").getTime();
    const where = (amount: number, note: string, at = NOW) => ({ userId: "c1", actorId: "admin1", reference: "ADMIN-DIRECT", amount, note, createdAt: { gte: new Date(at - 5000) } });
    const lastWhere = () => m.tx.walletTransaction.findFirst.mock.calls.at(-1)?.[0];

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });
    afterEach(() => vi.useRealTimers());

    it("credit: checks the signed positive amount, note, actor, reference and 5s window, once, before adjustWallet", async () => {
      expect((await adjust(12.5, "credit", "goodwill")).ok).toBe(true);
      expect(m.tx.walletTransaction.findFirst).toHaveBeenCalledTimes(1);
      expect(lastWhere()).toEqual({ where: where(1250, "goodwill"), select: { id: true } });
      expect(m.tx.walletTransaction.findFirst.mock.invocationCallOrder[0]).toBeLessThan(m.adjustWallet.mock.invocationCallOrder[0]!);
    });

    it("debit: checks the negative amount, so a debit after a same-size credit is not a duplicate", async () => {
      await adjust(5, "debit", "chargeback");
      expect(m.tx.walletTransaction.findFirst).toHaveBeenCalledTimes(1);
      expect(lastWhere()).toEqual({ where: where(-500, "chargeback"), select: { id: true } });
      expect(lastWhere().where.amount).toBe(-500);
      await adjust(5, "credit", "chargeback");
      expect(lastWhere().where.amount).toBe(500);
      expect(m.adjustWallet).toHaveBeenCalledTimes(2);
    });

    it("a different note or amount builds a different where", async () => {
      await adjust(5, "credit", "a");
      const first = lastWhere().where;
      await adjust(5, "credit", "b");
      expect(lastWhere().where).not.toEqual(first);
      expect(lastWhere().where.note).toBe("b");
      await adjust(6, "credit", "b");
      expect(lastWhere().where.amount).toBe(600);
    });

    it("proceeds with the write when nothing matches", async () => {
      m.tx.walletTransaction.findFirst.mockResolvedValueOnce(null);
      expect((await adjust(5)).ok).toBe(true);
      expect(m.adjustWallet).toHaveBeenCalledTimes(1);
    });

    it("the window follows the clock", async () => {
      await adjust(5, "credit", "w");
      expect(lastWhere().where.createdAt.gte).toEqual(new Date(NOW - 5000));
      vi.setSystemTime(NOW + 6000);
      await adjust(5, "credit", "w");
      expect(lastWhere().where.createdAt.gte).toEqual(new Date(NOW + 1000));
    });
  });

  it("converts 0.1 + 0.2 to exactly 30 minor", async () => {
    await adjust(0.1 + 0.2);
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ amount: 30 }));
  });

  it("rejects bad amounts and a missing reason before any transaction", async () => {
    for (const a of [NaN, Infinity, -Infinity, 0, -0, 1e9, 1.005, 0.001, "abc" as unknown as number]) expect((await adjust(a)).ok).toBe(false);
    expect((await adjust(5, "credit", "   ")).ok).toBe(false);
    expect(m.serializableTx).not.toHaveBeenCalled();
    expect(m.adjustWallet).not.toHaveBeenCalled();
  });

  it("treats a negative amount as its absolute value (drawer contract)", async () => {
    await adjust(-5);
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ amount: 500 }));
  });

  it("is ADMIN only: staff and customers touch nothing", async () => {
    for (const role of ["STAFF", "USER"]) {
      m.requireAdmin.mockRejectedValue(new Error(`403 ${role}`));
      expect((await adjust(5)).ok).toBe(false);
    }
    expect(m.serializableTx).not.toHaveBeenCalled();
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });
});

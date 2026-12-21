import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const tx: Record<string, any> = { // eslint-disable-line @typescript-eslint/no-explicit-any -- mock surface
    user: { findUniqueOrThrow: vi.fn() },
    walletRecipient: { upsert: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  };
  const prisma: Record<string, any> = { // eslint-disable-line @typescript-eslint/no-explicit-any -- mock surface
    user: { findUnique: vi.fn() },
    walletRecipient: { deleteMany: vi.fn() },
  };
  return {
    tx,
    prisma,
    user: { id: "u1", email: "sender@example.com", name: "Sender", role: "USER" } as Record<string, unknown>,
    adjustWallet: vi.fn(),
    serializableTx: vi.fn(),
    audit: vi.fn(async () => undefined),
    notifyUser: vi.fn(async () => ({})),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireUser: async () => m.user }));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/notify", () => ({ notifyUser: m.notifyUser }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", maxOrderAmount: null, maxWalletCap: null }) }));
vi.mock("@/lib/wallet", async (orig) => ({ ...(await orig<typeof import("@/lib/wallet")>()), adjustWallet: m.adjustWallet }));
vi.mock("@/lib/wallet-tx", () => ({ serializableTx: m.serializableTx }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { removeSavedRecipientAction, transferWalletAction } from "@/actions/wallet-transfers";
import { InsufficientFundsError } from "@/lib/wallet";
import { resetRateLimits } from "@/lib/rate-limit";

const recipient = (o: Record<string, unknown> = {}) => ({ id: "u2", email: "friend@example.com", name: "Friend", status: "ACTIVE", isActive: true, maxOrderAmount: null, maxWalletCap: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimits();
  m.user = { id: "u1", email: "sender@example.com", name: "Sender", role: "USER" };
  m.prisma.user.findUnique.mockResolvedValue(recipient());
  m.serializableTx.mockImplementation(async (fn: (t: unknown) => unknown) => fn(m.tx));
  m.adjustWallet.mockImplementation(async (_tx: unknown, i: { amount: number }) => ({ balanceAfter: i.amount < 0 ? 4000 : 9000 }));
  m.tx.user.findUniqueOrThrow.mockResolvedValue({ walletBalance: 0 });
  m.tx.walletRecipient.findMany.mockResolvedValue([]);
});

describe("transferWalletAction", () => {
  it("debits the sender and credits the recipient in ONE serializable transaction", async () => {
    const r = await transferWalletAction({ email: "Friend@Example.com", amountMajor: "10", note: "thanks" });
    expect(r.ok).toBe(true);
    expect(m.serializableTx).toHaveBeenCalledTimes(1);
    expect(m.adjustWallet).toHaveBeenCalledTimes(2);
    const [out, inn] = m.adjustWallet.mock.calls;
    expect(out[0]).toBe(m.tx);
    expect(inn[0]).toBe(m.tx);
    expect(out[1]).toMatchObject({ userId: "u1", amount: -1000, type: "TRANSFER_OUT", actorId: "u1" });
    expect(inn[1]).toMatchObject({ userId: "u2", amount: 1000, type: "TRANSFER_IN", actorId: "u1" });
    expect(out[1].reference).toBe(inn[1].reference);
    expect(inn[1].note).not.toContain("sender@example.com");
    expect(m.audit).toHaveBeenCalledWith("u1", "wallet.transfer", { type: "user", id: "u2" }, expect.objectContaining({ amount: 1000 }), m.tx);
    expect(r.ok && r.data).toMatchObject({ recipientEmail: "friend@example.com", amount: 1000, balanceAfter: 4000 });
  });

  it("saves the recipient for next time (same transaction)", async () => {
    await transferWalletAction({ email: "friend@example.com", amountMajor: 5 });
    expect(m.tx.walletRecipient.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerId_recipientId: { ownerId: "u1", recipientId: "u2" } }, create: { ownerId: "u1", recipientId: "u2" } }));
  });

  it("blocks a self-transfer (any case) before touching the database", async () => {
    const r = await transferWalletAction({ email: "  SENDER@example.com ", amountMajor: 5 });
    expect(r.ok).toBe(false);
    expect(m.prisma.user.findUnique).not.toHaveBeenCalled();
    expect(m.serializableTx).not.toHaveBeenCalled();
  });

  it("rejects a non-positive or malformed amount and a bad email", async () => {
    for (const input of [{ email: "friend@example.com", amountMajor: 0 }, { email: "friend@example.com", amountMajor: -3 }, { email: "friend@example.com", amountMajor: "x" }, { email: "nope", amountMajor: 5 }]) {
      expect((await transferWalletAction(input)).ok).toBe(false);
    }
    expect(m.adjustWallet).not.toHaveBeenCalled();
  });

  it("fails cleanly on insufficient balance and never credits the recipient or saves them", async () => {
    m.adjustWallet.mockRejectedValueOnce(new InsufficientFundsError());
    const r = await transferWalletAction({ email: "friend@example.com", amountMajor: 9999 });
    expect(r).toEqual({ ok: false, error: "Your wallet balance is too low for this transfer." });
    expect(m.adjustWallet).toHaveBeenCalledTimes(1);
    expect(m.tx.walletRecipient.upsert).not.toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("rejects unknown, suspended and inactive recipients with the same message", async () => {
    for (const row of [null, recipient({ status: "SUSPENDED" }), recipient({ isActive: false })]) {
      m.prisma.user.findUnique.mockResolvedValueOnce(row);
      expect(await transferWalletAction({ email: "friend@example.com", amountMajor: 5 })).toEqual({ ok: false, error: "No active account uses that email." });
    }
    expect(m.serializableTx).not.toHaveBeenCalled();
  });

  it("respects the recipient's wallet cap", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce(recipient({ maxWalletCap: 5000 }));
    m.tx.user.findUniqueOrThrow.mockResolvedValueOnce({ walletBalance: 4500 });
    const r = await transferWalletAction({ email: "friend@example.com", amountMajor: 10 });
    expect(r.ok).toBe(false);
    expect(m.adjustWallet).not.toHaveBeenCalled();
  });

  it("rate-limits repeated transfers", async () => {
    let last;
    for (let i = 0; i < 12; i++) last = await transferWalletAction({ email: "friend@example.com", amountMajor: 1 });
    expect(last).toEqual({ ok: false, error: "Too many transfers, try again in a minute." });
  });
});

describe("removeSavedRecipientAction", () => {
  it("only deletes the caller's own saved recipient", async () => {
    m.prisma.walletRecipient.deleteMany.mockResolvedValueOnce({ count: 1 });
    expect((await removeSavedRecipientAction("r1")).ok).toBe(true);
    expect(m.prisma.walletRecipient.deleteMany).toHaveBeenCalledWith({ where: { id: "r1", ownerId: "u1" } });
    m.prisma.walletRecipient.deleteMany.mockResolvedValueOnce({ count: 0 });
    expect((await removeSavedRecipientAction("someone-elses")).ok).toBe(false);
  });
});

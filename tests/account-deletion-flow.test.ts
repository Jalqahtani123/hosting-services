import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock surface, typed loosely on purpose
  const prisma: Record<string, any> = {
    user: { findUnique: vi.fn() },
    accountDeletionRequest: { findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    notification: { updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  return {
    prisma,
    session: { admin: { id: "admin1", role: "ADMIN", email: "owner@x.test" } as Record<string, unknown>, user: { id: "u1", role: "USER", email: "cust@x.test" } as Record<string, unknown> },
    requireAdmin: vi.fn(),
    audit: vi.fn(async () => undefined),
    notifyUser: vi.fn(async () => ({})),
    facts: vi.fn(),
    perform: vi.fn(async () => ({ remoteFailures: [], message: "Account deleted." })),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireAdmin: m.requireAdmin, requireUser: async () => m.session.user }));
vi.mock("@/lib/rbac", () => ({ rootAdminId: async () => "admin1" }));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/notify", () => ({ notifyUser: m.notifyUser }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR" }) }));
vi.mock("@/lib/account-deletion-service", () => ({ loadDeletionFacts: m.facts, performAccountDeletion: m.perform }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { cancelDeletionRequestAction, deletionPreflightAction, requestAccountDeletionAction, respondDeletionRequestAction } from "@/actions/account-deletion";

const PROTECTED = { walletBalance: 5000, lifetimeSpend: 20000, paidPayments: 3, activeServers: 1 };
const EMPTY = { walletBalance: 0, lifetimeSpend: 0, paidPayments: 0, activeServers: 0 };
const row = (o: Record<string, unknown> = {}) => ({ id: "r1", userId: "u1", requestedById: "admin1", reason: "Fraud ring", status: "PENDING", walletBalance: 5000, lifetimeSpend: 20000, activeServers: 1, createdAt: new Date("2026-01-01T00:00:00Z"), ...o });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue(m.session.admin);
  m.prisma.user.findUnique.mockResolvedValue({ id: "u1", role: "USER", email: "cust@x.test" });
  m.facts.mockResolvedValue(PROTECTED);
  m.prisma.accountDeletionRequest.findFirst.mockResolvedValue(null);
  m.prisma.accountDeletionRequest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
  m.prisma.accountDeletionRequest.updateMany.mockResolvedValue({ count: 1 });
  m.prisma.accountDeletionRequest.findUnique.mockResolvedValue(row());
  m.prisma.accountDeletionRequest.findUniqueOrThrow.mockResolvedValue(row());
});

describe("deletionPreflightAction", () => {
  it("reports whether the account is protected and any open request", async () => {
    m.prisma.accountDeletionRequest.findFirst.mockResolvedValue(row());
    const r = await deletionPreflightAction("u1");
    expect(r.ok && r.data).toMatchObject({ protected: true, reasons: expect.arrayContaining(["wallet balance"]), pending: { id: "r1", reason: "Fraud ring" } });
  });
});

describe("requestAccountDeletionAction (protected account)", () => {
  it("rejects an empty or too-short reason and creates nothing", async () => {
    for (const reason of ["", "   ", "abc"]) expect((await requestAccountDeletionAction("u1", reason)).ok).toBe(false);
    expect(m.prisma.accountDeletionRequest.create).not.toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("creates a pending request, sends the inbox notice with reason + balance and audits it, without deleting anything", async () => {
    const r = await requestAccountDeletionAction("u1", "  Chargeback   abuse  ");
    expect(r.ok).toBe(true);
    expect(m.prisma.accountDeletionRequest.create.mock.calls[0][0].data).toMatchObject({ userId: "u1", requestedById: "admin1", reason: "Chargeback abuse", walletBalance: 5000, lifetimeSpend: 20000, activeServers: 1 });
    const notice = m.notifyUser.mock.calls[0] as unknown as [string, { title: string; body: string; level: string }];
    expect(notice[0]).toBe("u1");
    expect(notice[1].title).toBe("The owner has requested to delete your account");
    expect(notice[1].body).toContain("Reason: Chargeback abuse");
    expect(notice[1].body).toContain("50 QAR");
    expect(m.audit).toHaveBeenCalledWith("admin1", "account.deletion_requested", { type: "user", id: "u1" }, expect.objectContaining({ reason: "Chargeback abuse", walletBalance: 5000 }));
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("refuses an empty account (it is deleted directly, no request) and a second open request", async () => {
    m.facts.mockResolvedValue(EMPTY);
    expect((await requestAccountDeletionAction("u1", "No longer needed")).ok).toBe(false);
    m.facts.mockResolvedValue(PROTECTED);
    m.prisma.accountDeletionRequest.findFirst.mockResolvedValue(row());
    expect((await requestAccountDeletionAction("u1", "Second try please")).ok).toBe(false);
    expect(m.prisma.accountDeletionRequest.create).not.toHaveBeenCalled();
  });

  it("is admin-only and never targets an admin or the owner", async () => {
    m.requireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    expect((await requestAccountDeletionAction("u1", "Some reason here")).ok).toBe(false);
    expect(m.prisma.accountDeletionRequest.create).not.toHaveBeenCalled();
    m.prisma.user.findUnique.mockResolvedValue({ id: "a2", role: "ADMIN", email: "a2@x.test" });
    expect((await requestAccountDeletionAction("a2", "Some reason here")).ok).toBe(false);
  });
});

describe("respondDeletionRequestAction (customer answers)", () => {
  it("Agree: claims the request atomically, audits the approval and finalizes the deletion with the owner as actor", async () => {
    const r = await respondDeletionRequestAction("r1", "AGREE");
    expect(r.ok && r.data).toEqual({ deleted: true });
    expect(m.prisma.accountDeletionRequest.updateMany).toHaveBeenCalledWith({ where: { id: "r1", userId: "u1", status: "PENDING" }, data: expect.objectContaining({ status: "APPROVED" }) });
    expect(m.audit).toHaveBeenCalledWith("u1", "account.deletion_approved", { type: "user", id: "u1" }, expect.objectContaining({ reason: "Fraud ring" }));
    expect(m.perform).toHaveBeenCalledWith("admin1", "u1", "Fraud ring", { kind: "customer_agreed", requestId: "r1" }, { agreedByCustomer: true });
  });

  it("Decline: keeps the account, records the outcome and never deletes", async () => {
    const r = await respondDeletionRequestAction("r1", "DECLINE");
    expect(r.ok && r.data).toEqual({ deleted: false });
    expect(m.prisma.accountDeletionRequest.updateMany.mock.calls[0][0].data.status).toBe("DECLINED");
    expect(m.audit).toHaveBeenCalledWith("u1", "account.deletion_declined", { type: "user", id: "u1" }, expect.objectContaining({ requestId: "r1" }));
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("only the account holder can answer: someone else's request looks nonexistent", async () => {
    m.prisma.accountDeletionRequest.findUnique.mockResolvedValue(row({ userId: "someone-else" }));
    expect((await respondDeletionRequestAction("r1", "AGREE")).ok).toBe(false);
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("an answered or cancelled request cannot be answered again, and a lost claim race deletes nothing", async () => {
    for (const status of ["APPROVED", "DECLINED", "CANCELLED"]) {
      m.prisma.accountDeletionRequest.findUnique.mockResolvedValue(row({ status }));
      expect((await respondDeletionRequestAction("r1", "AGREE")).ok).toBe(false);
    }
    m.prisma.accountDeletionRequest.findUnique.mockResolvedValue(row());
    m.prisma.accountDeletionRequest.updateMany.mockResolvedValue({ count: 0 });
    expect((await respondDeletionRequestAction("r1", "AGREE")).ok).toBe(false);
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("if the deletion itself fails the request is reopened, so nothing is lost and the customer can retry", async () => {
    m.perform.mockRejectedValueOnce(new Error("docker down"));
    const r = await respondDeletionRequestAction("r1", "AGREE");
    expect(r.ok).toBe(false);
    expect(m.prisma.accountDeletionRequest.updateMany).toHaveBeenLastCalledWith({ where: { id: "r1", status: "APPROVED" }, data: { status: "PENDING", resolvedAt: null } });
  });
});

describe("cancelDeletionRequestAction (owner withdraws)", () => {
  it("cancels a pending request, clears the inbox notice, tells the customer and audits it", async () => {
    const r = await cancelDeletionRequestAction("r1");
    expect(r.ok).toBe(true);
    expect(m.prisma.accountDeletionRequest.updateMany.mock.calls[0][0]).toEqual({ where: { id: "r1", status: "PENDING" }, data: expect.objectContaining({ status: "CANCELLED" }) });
    expect(m.prisma.notification.updateMany).toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledWith("admin1", "account.deletion_cancelled", { type: "user", id: "u1" }, { requestId: "r1" });
  });
  it("cannot cancel a request that was already answered", async () => {
    m.prisma.accountDeletionRequest.updateMany.mockResolvedValue({ count: 0 });
    expect((await cancelDeletionRequestAction("r1")).ok).toBe(false);
    expect(m.audit).not.toHaveBeenCalled();
  });
});

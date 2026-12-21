import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock surface, typed loosely on purpose
  const prisma: Record<string, any> = { user: { findUnique: vi.fn() } };
  return { prisma, facts: vi.fn(), perform: vi.fn(async () => ({ remoteFailures: [] as string[], message: "Account deleted." })) };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireAdmin: async () => ({ id: "admin1", role: "ADMIN" }), requireUser: vi.fn(), isStaff: () => true }));
vi.mock("@/lib/rbac", () => ({ rootAdminId: async () => "admin1", requireAnyPermission: vi.fn(), assertAssignableRole: vi.fn(), normalizePermissions: (x: unknown) => x, ForbiddenError: class extends Error {} }));
vi.mock("@/lib/account-deletion-service", () => ({ loadDeletionFacts: m.facts, performAccountDeletion: m.perform }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));
vi.mock("@/lib/reset", () => ({ createResetLink: vi.fn() }));
vi.mock("@/lib/servers", () => ({ suspendServer: vi.fn() }));
vi.mock("@/lib/request-origin", () => ({ requestOrigin: async () => "http://localhost" }));

import { deleteUserPermanentlyAction } from "@/actions/admin/users";

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.user.findUnique.mockResolvedValue({ id: "u1", role: "USER", email: "cust@x.test" });
});

describe("deleteUserPermanentlyAction", () => {
  it("an empty account is deleted directly with a neutral default reason (plain confirmation only)", async () => {
    m.facts.mockResolvedValue({ walletBalance: 0, lifetimeSpend: 0, paidPayments: 0, activeServers: 0 });
    const r = await deleteUserPermanentlyAction("u1", "");
    expect(r.ok).toBe(true);
    expect(m.perform).toHaveBeenCalledWith("admin1", "u1", "Account removed by the owner", { kind: "admin" });
  });

  it("keeps a reason the owner typed", async () => {
    m.facts.mockResolvedValue({ walletBalance: 0, lifetimeSpend: 0, paidPayments: 0, activeServers: 0 });
    await deleteUserPermanentlyAction("u1", "Spam signup");
    expect(m.perform).toHaveBeenCalledWith("admin1", "u1", "Spam signup", { kind: "admin" });
  });

  it.each([
    ["wallet balance", { walletBalance: 100, lifetimeSpend: 0, paidPayments: 0, activeServers: 0 }],
    ["lifetime spend", { walletBalance: 0, lifetimeSpend: 5000, paidPayments: 0, activeServers: 0 }],
    ["payment history", { walletBalance: 0, lifetimeSpend: 0, paidPayments: 1, activeServers: 0 }],
    ["an active server", { walletBalance: 0, lifetimeSpend: 0, paidPayments: 0, activeServers: 1 }],
  ])("a protected account (%s) can never be deleted directly, even by calling the action", async (_l, facts) => {
    m.facts.mockResolvedValue(facts);
    const r = await deleteUserPermanentlyAction("u1", "Long enough reason");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/deletion request/i);
    expect(m.perform).not.toHaveBeenCalled();
  });
});

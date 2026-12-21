import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  user: { id: "u1", name: "Cust", email: "c@example.com", role: "USER", discordUsername: null } as Record<string, unknown>,
  staff: false,
  ticket: { id: 7, userId: "u1", status: "OPEN" } as Record<string, unknown> | null,
  revalidatePath: vi.fn(),
  notifyDiscord: vi.fn(),
  notifyUser: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("@/lib/session", () => ({ requireUser: async () => m.user, isStaff: () => m.staff }));
vi.mock("@/lib/rbac", () => ({ requirePermission: async () => ({ user: m.user }) }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: m.notifyDiscord }));
vi.mock("@/lib/notify", () => ({ notifyUser: m.notifyUser }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ticket: { findUnique: async () => m.ticket, update: vi.fn(async () => ({})) },
    ticketMessage: {
      create: vi.fn(async ({ data }: { data: { body: string; isStaff: boolean } }) => ({ id: "msg1", ticketId: 7, body: data.body, isStaff: data.isStaff, createdAt: new Date("2026-01-01T00:00:00Z"), author: { name: m.user.name, email: m.user.email } })),
    },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  },
}));

import { replyTicket } from "@/actions/tickets";

beforeEach(() => {
  m.staff = false;
  m.user = { id: "u1", name: "Cust", email: "c@example.com", role: "USER", discordUsername: null };
  m.ticket = { id: 7, userId: "u1", status: "OPEN" };
  m.revalidatePath.mockClear();
  m.notifyDiscord.mockReset().mockResolvedValue(undefined);
  m.notifyUser.mockReset().mockResolvedValue(undefined);
});

describe("replyTicket", () => {
  it("returns the saved message immediately and revalidates nothing", async () => {
    const r = await replyTicket(7, "  hello there  ");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toEqual({ id: "msg1", body: "hello there", isStaff: false, createdAt: "2026-01-01T00:00:00.000Z", author: "Cust" });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });

  it("does not wait for Discord: a notification that never settles cannot delay the response", async () => {
    m.notifyDiscord.mockReturnValue(new Promise(() => undefined));
    const r = await Promise.race([replyTicket(7, "hi"), new Promise<"timeout">((res) => setTimeout(() => res("timeout"), 500))]);
    expect(r).not.toBe("timeout");
  });

  it("does not wait for the in-app notification when staff reply", async () => {
    m.staff = true;
    m.user = { id: "s1", name: "Sam", email: "s@example.com", role: "STAFF", discordUsername: null };
    m.notifyUser.mockReturnValue(new Promise(() => undefined));
    const r = await Promise.race([replyTicket(7, "on it"), new Promise<"timeout">((res) => setTimeout(() => res("timeout"), 500))]);
    expect(r).not.toBe("timeout");
    if (typeof r === "object" && r.ok) expect(r.data).toMatchObject({ isStaff: true });
  });

  it("a failing notification never fails the reply", async () => {
    m.notifyDiscord.mockRejectedValue(new Error("webhook down"));
    expect((await replyTicket(7, "hi")).ok).toBe(true);
  });

  it("still rejects another customer's ticket, closed tickets and empty text", async () => {
    m.ticket = { id: 7, userId: "someone-else", status: "OPEN" };
    expect((await replyTicket(7, "hi")).ok).toBe(false);
    m.ticket = { id: 7, userId: "u1", status: "CLOSED" };
    expect((await replyTicket(7, "hi")).ok).toBe(false);
    m.ticket = { id: 7, userId: "u1", status: "OPEN" };
    expect((await replyTicket(7, "   ")).ok).toBe(false);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    walletTopupRequest: { findFirst: vi.fn(), create: vi.fn(), count: vi.fn() },
    ticket: { findFirst: vi.fn() },
  },
  user: { id: "u1", name: "Sam", email: "cust@example.com", role: "USER", walletBalance: 0 },
  requireUser: vi.fn(),
  createTicket: vi.fn(),
  notifyTopupRequest: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireUser: m.requireUser, requireAdmin: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUser: vi.fn() }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", brandName: "DriftPVP", discordInviteUrl: "https://discord.gg/abc", minTopUp: 1000 }) }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: vi.fn() }));
vi.mock("@/lib/request-origin", () => ({ linkBase: async () => "https://panel.example.test" }));
vi.mock("@/lib/topup", () => ({ validateTopUpAmount: () => null }));
vi.mock("@/lib/topup-webhook", () => ({ notifyTopupRequest: m.notifyTopupRequest }));
vi.mock("@/actions/tickets", () => ({ createTicket: m.createTicket }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createTopupRequestAction, openTopupWebsiteTicketAction } from "@/actions/topup-requests";
import { DISCORD_VERIFICATION_NOTE, supportTicketUrl, topupTicketSubject, websiteTicketContent } from "@/lib/topup-request";

const row = (o: Record<string, unknown> = {}) => ({ id: "t1", code: "DP-7K3M", userId: "u1", amount: 5000, method: "BANK_TRANSFER", status: "PENDING", ...o });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireUser.mockResolvedValue(m.user);
  m.prisma.walletTopupRequest.findFirst.mockResolvedValue(row());
  m.prisma.ticket.findFirst.mockResolvedValue(null);
  m.createTicket.mockResolvedValue({ ok: true, data: { id: 42 }, message: "Ticket #42 opened" });
});

describe("website ticket content", () => {
  it("is pre-filled with code, email, method, amount and the Discord verification note", () => {
    const c = websiteTicketContent({ code: "DP-7K3M", email: "cust@example.com", amountMinor: 5000, method: "BANK_TRANSFER", currency: "QAR" });
    expect(c.subject).toBe("Top-up DP-7K3M");
    expect(c.body).toContain("Order Code: DP-7K3M");
    expect(c.body).toContain("Email: cust@example.com");
    expect(c.body).toContain("Method: Bank transfer");
    expect(c.body).toMatch(/Amount: .*50/);
    expect(c.body).toContain(DISCORD_VERIFICATION_NOTE);
  });
  it("says the amount is agreed in the ticket for Ask in ticket", () => {
    expect(websiteTicketContent({ code: "DP-7K3M", email: "a@b.c", amountMinor: null, method: "DISCORD_TICKET", currency: "QAR" }).body).toContain("To be agreed in the ticket");
  });
  it("links to the support ticket view", () => {
    expect(supportTicketUrl(42)).toBe("/dashboard/support?ticket=42");
    expect(topupTicketSubject("DP-7K3M")).toBe("Top-up DP-7K3M");
  });
});

describe("openTopupWebsiteTicketAction", () => {
  it("creates a BILLING ticket through createTicket with the pre-filled content and returns its link", async () => {
    const r = await openTopupWebsiteTicketAction("DP-7K3M");
    expect(r).toMatchObject({ ok: true, data: { ticketId: 42, url: "/dashboard/support?ticket=42", existing: false } });
    expect(m.createTicket).toHaveBeenCalledTimes(1);
    const arg = m.createTicket.mock.calls[0][0];
    expect(arg).toMatchObject({ category: "BILLING", subject: "Top-up DP-7K3M" });
    expect(arg.body).toContain("DP-7K3M");
    expect(arg.body).toContain("Bank transfer");
    expect(m.prisma.walletTopupRequest.findFirst).toHaveBeenCalledWith({ where: { code: "DP-7K3M", userId: "u1" } });
  });

  it("is idempotent: an existing ticket for the code is reused, no second one is created", async () => {
    m.prisma.ticket.findFirst.mockResolvedValue({ id: 7 });
    const r = await openTopupWebsiteTicketAction("DP-7K3M");
    expect(r).toMatchObject({ ok: true, data: { ticketId: 7, url: "/dashboard/support?ticket=7", existing: true } });
    expect(m.createTicket).not.toHaveBeenCalled();
  });

  it("only the owner can open it (lookup is scoped to the user) and unknown codes fail", async () => {
    m.prisma.walletTopupRequest.findFirst.mockResolvedValue(null);
    expect(await openTopupWebsiteTicketAction("DP-7K3M")).toEqual({ ok: false, error: "Request not found" });
    expect(m.createTicket).not.toHaveBeenCalled();
  });

  it("rejects malformed codes and already reviewed requests", async () => {
    expect(await openTopupWebsiteTicketAction("nope")).toMatchObject({ ok: false });
    expect(m.prisma.walletTopupRequest.findFirst).not.toHaveBeenCalled();
    m.prisma.walletTopupRequest.findFirst.mockResolvedValue(row({ status: "APPROVED" }));
    expect(await openTopupWebsiteTicketAction("DP-7K3M")).toMatchObject({ ok: false });
    expect(m.createTicket).not.toHaveBeenCalled();
  });

  it("passes through createTicket's own refusals (auth / open-ticket limit)", async () => {
    m.createTicket.mockResolvedValue({ ok: false, error: "You have too many open tickets, please wait for staff to reply." });
    expect(await openTopupWebsiteTicketAction("DP-7K3M")).toEqual({ ok: false, error: "You have too many open tickets, please wait for staff to reply." });
  });

  it("requires a signed-in user", async () => {
    m.requireUser.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;/login" }));
    await expect(openTopupWebsiteTicketAction("DP-7K3M")).rejects.toThrow();
    expect(m.createTicket).not.toHaveBeenCalled();
  });
});

describe("request creation is unchanged", () => {
  it("still stores a PENDING request and sends the top-up webhook before any ticket choice", async () => {
    m.prisma.walletTopupRequest.count.mockResolvedValue(0);
    m.prisma.walletTopupRequest.create.mockResolvedValue(row());
    const r = await createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: "50" });
    expect(r).toMatchObject({ ok: true, data: { code: "DP-7K3M" } });
    expect(m.prisma.walletTopupRequest.create.mock.calls[0][0].data.status).toBe("PENDING");
    expect(m.notifyTopupRequest).toHaveBeenCalledTimes(1);
    expect(m.createTicket).not.toHaveBeenCalled();
  });
});

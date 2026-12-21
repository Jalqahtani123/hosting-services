import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Lets the card be rendered in a post-submit state without a DOM: overrides useState's initial values by call order.
const hook = vi.hoisted(() => ({ overrides: {} as Record<number, unknown>, calls: 0 }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return { ...actual, default: actual, useState: (init: unknown) => actual.useState(hook.calls in hook.overrides ? hook.overrides[hook.calls++] : (hook.calls++, init)) };
});
vi.mock("@/components/ui/use-action", () => ({ useAction: () => ({ run: vi.fn(), pending: false }) }));
vi.mock("@/components/time-ago", () => ({ TimeAgo: () => null }));

const m = vi.hoisted(() => ({
  prisma: {
    walletTopupRequest: { findFirst: vi.fn(), create: vi.fn(), count: vi.fn() },
    ticket: { findFirst: vi.fn(), findMany: vi.fn() },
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
import { BankTopupCard } from "@/components/wallet/bank-topup-card";
import { DISCORD_VERIFICATION_NOTE, supportTicketUrl, topupRowLabel, topupTicketSubject, websiteTicketContent } from "@/lib/topup-request";
import { topupTicketIds } from "@/lib/topup-tickets";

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


// useState order in BankTopupCard: 0 method, 1 amount, 2 ask, 3 created, 4 copied, 5 destination, 6 website.
const created = (method: "BANK_TRANSFER" | "DISCORD_TICKET") => ({ code: "DP-7K3M", email: "cust@example.com", amount: 5000, method, discordUrl: "https://discord.gg/abc" });
const card = (overrides: Record<number, unknown> = {}) => {
  hook.overrides = overrides;
  hook.calls = 0;
  return renderToStaticMarkup(createElement(BankTopupCard, { currency: "QAR", minTopUp: 1000, recent: [] }));
};
const DISCORD_STRINGS = [/Discord/i, /topup-copy/, /topup-verification-note/, /topup-open-discord-ticket/, /topup-ticket-link/];

describe("top-up card flow rule (rendered)", () => {
  it("pre-submit bank transfer: header, intro and hint never mention Discord; Website Ticket wording", () => {
    const out = card();
    expect(out).toContain("Bank transfer");
    expect(out).toContain("open a Website Ticket with your Order Code");
    expect(out).toContain("in your Website Ticket");
    // The method toggle legitimately offers the Discord choice; everything else must be Discord-free.
    expect(out.replace(/<button[^>]*topup-method-DISCORD_TICKET[^>]*>.*?<\/button>/, "")).not.toMatch(/Discord/i);
  });
  it("pre-submit Discord method uses Discord header and hint", () => {
    const out = card({ 0: "DISCORD_TICKET" });
    expect(out).toContain("Discord ticket</h2>");
    expect(out).toContain("quote your Order Code in a Discord ticket");
    expect(out).toContain("on Discord.");
  });
  it("after BANK_TRANSFER submit: only the website button; no Discord button, copy, link or note", () => {
    const out = card({ 3: created("BANK_TRANSFER") });
    expect(out).toContain('data-testid="topup-open-website-ticket"');
    expect(out).toContain("Open Website Ticket");
    expect(out).toContain("DP-7K3M");
    expect(out).not.toMatch(/Discord/i);
    for (const re of DISCORD_STRINGS.slice(1)) expect(out).not.toMatch(re);
    expect(out).not.toContain('data-testid="topup-website-ticket-link"');
  });
  it("shows the View ticket link only once a website ticket exists", () => {
    const out = card({ 3: created("BANK_TRANSFER"), 5: "website", 6: { ticketId: 42, url: "/dashboard/support?ticket=42", existing: false } });
    expect(out).toContain("View ticket #42");
    expect(out).toContain('href="/dashboard/support?ticket=42"');
  });
  it("after DISCORD_TICKET submit: Discord button, copy, link and note; no website button", () => {
    const out = card({ 3: created("DISCORD_TICKET"), 5: "discord" });
    expect(out).toContain("Open Discord Ticket");
    expect(out).toContain("Copy message for Discord ticket");
    expect(out).toContain('data-testid="topup-ticket-link"');
    expect(out).toContain(DISCORD_VERIFICATION_NOTE);
    expect(out).not.toContain("topup-open-website-ticket");
    expect(out).not.toContain("View ticket");
  });
  describe("purple spec classes, per button", () => {
    const T = "transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";
    const WEBSITE_UNSELECTED = `w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-[#7c3aed] text-[#f5f5f7] hover:bg-[#6d28d9] hover:border-[#a78bfa] border border-[#6d28d9] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] ${T}`;
    const WEBSITE_SELECTED = `w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-[#8b5cf6]/20 text-[#ede9fe] border border-[#a78bfa]/45 shadow-[inset_0_1px_0_rgba(196,181,253,0.30),0_8px_24px_rgba(76,29,149,0.28)] backdrop-blur-md ${T}`;
    const DISCORD_SELECTED = `w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-[#8b5cf6]/16 text-[#ede9fe] border border-[#a78bfa]/40 ${T}`;
    const COPY = `w-full rounded-xl px-3 py-2 text-xs font-medium text-white/70 hover:text-white bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] ${T}`;
    const tag = (out: string, testid: string) => out.match(new RegExp(`<button[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
    const cls = (out: string, testid: string) => tag(out, testid).match(/class="([^"]*)"/)?.[1] ?? "";

    it("unselected Open Website Ticket carries the full spec class incl. disabled styling", () => {
      expect(cls(card({ 3: created("BANK_TRANSFER") }), "topup-open-website-ticket")).toContain(WEBSITE_UNSELECTED);
    });
    it("selected Open Website Ticket carries the full spec class incl. disabled styling", () => {
      expect(cls(card({ 3: created("BANK_TRANSFER"), 5: "website" }), "topup-open-website-ticket")).toContain(WEBSITE_SELECTED);
    });
    it("Open Discord Ticket (selected) and Copy message each carry their own full spec class", () => {
      const d = card({ 3: created("DISCORD_TICKET"), 5: "discord" });
      expect(cls(d, "topup-open-discord-ticket")).toContain(DISCORD_SELECTED);
      expect(cls(d, "topup-copy")).toContain(COPY);
    });
  });
});

// WCAG 2.x contrast ratio of two #rrggbb colours.
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("Open Website Ticket button contrast", () => {
  const out = card({ 3: created("BANK_TRANSFER") });
  it("keeps WCAG AA (>= 4.5:1) for its text at rest and on hover", () => {
    expect(contrast("#f5f5f7", "#7c3aed")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#f5f5f7", "#6d28d9")).toBeGreaterThanOrEqual(4.5);
    // the previous hover colour was the failing one (about 3.9:1)
    expect(contrast("#f5f5f7", "#8b5cf6")).toBeLessThan(4.5);
  });
  it("hovers to the darker purple (still purple, still lifted by a brighter border), never the old light one", () => {
    expect(out).toContain("bg-[#7c3aed]");
    expect(out).toContain("hover:bg-[#6d28d9]");
    expect(out).toContain("hover:border-[#a78bfa]");
    expect(out).not.toContain("hover:bg-[#8b5cf6]");
  });
});

const recentRow = (o: Record<string, unknown> = {}) => ({ id: "r1", code: "DP-7K3M", amount: 5000, method: "BANK_TRANSFER" as const, status: "PENDING" as const, createdAt: "2026-12-21T10:00:00.000Z", ...o });
const cardWithRecent = (recent: unknown[]) => {
  hook.overrides = {};
  hook.calls = 0;
  return renderToStaticMarkup(createElement(BankTopupCard, { currency: "QAR", minTopUp: 1000, recent: recent as never }));
};
const recentList = (html: string) => html.slice(html.indexOf('data-testid="topup-recent"'));

describe("Your recent requests", () => {
  it("shows View ticket #N straight away when a website ticket already exists (e.g. after a reload)", () => {
    const html = recentList(cardWithRecent([recentRow({ ticketId: 42 })]));
    expect(html).toContain('data-testid="topup-recent-ticket-link"');
    expect(html).toContain('href="/dashboard/support?ticket=42"');
    expect(html).toContain("View ticket #42");
  });
  it("shows no ticket link for a request without a ticket yet", () => {
    const html = recentList(cardWithRecent([recentRow({ ticketId: null }), recentRow({ id: "r2", code: "DP-9XZA" })]));
    expect(html).not.toContain("topup-recent-ticket-link");
    expect(html).not.toContain("View ticket");
  });
  it("labels bank-transfer rows as bank transfer / website ticket, with no Discord text", () => {
    const withTicket = recentList(cardWithRecent([recentRow({ ticketId: 42 })]));
    const without = recentList(cardWithRecent([recentRow()]));
    expect(withTicket).toContain("Bank transfer · Website ticket");
    expect(without).toContain("Bank transfer");
    expect(withTicket).not.toMatch(/Discord/i);
    expect(without).not.toMatch(/Discord/i);
  });
  it("still names a Discord-ticket request by its own method", () => {
    expect(recentList(cardWithRecent([recentRow({ method: "DISCORD_TICKET" })]))).toContain("Discord ticket");
    expect(topupRowLabel("DISCORD_TICKET", false)).toBe("Discord ticket");
    expect(topupRowLabel("BANK_TRANSFER", false)).toBe("Bank transfer");
    expect(topupRowLabel("BANK_TRANSFER", true)).toBe("Bank transfer · Website ticket");
  });
});

describe("topupTicketIds", () => {
  it("maps each DP-XXXX code to the customer's BILLING ticket and uses the oldest when there are several", async () => {
    m.prisma.ticket.findMany.mockResolvedValue([
      { id: 7, subject: topupTicketSubject("DP-7K3M") },
      { id: 9, subject: topupTicketSubject("DP-7K3M") },
      { id: 12, subject: topupTicketSubject("DP-9XZA") },
    ]);
    expect(await topupTicketIds("u1", ["DP-7K3M", "DP-9XZA", "DP-NONE"])).toEqual({ "DP-7K3M": 7, "DP-9XZA": 12 });
    expect(m.prisma.ticket.findMany).toHaveBeenCalledWith({ where: { userId: "u1", category: "BILLING", subject: { in: ["Top-up DP-7K3M", "Top-up DP-9XZA", "Top-up DP-NONE"] } }, orderBy: { createdAt: "asc" }, select: { id: true, subject: true } });
  });
  it("makes no query when there are no requests", async () => {
    m.prisma.ticket.findMany.mockClear();
    expect(await topupTicketIds("u1", [])).toEqual({});
    expect(m.prisma.ticket.findMany).not.toHaveBeenCalled();
  });
  it("the website-ticket action looks for the same BILLING ticket, so it never duplicates the one the page links to", async () => {
    await openTopupWebsiteTicketAction("DP-7K3M");
    expect(m.prisma.ticket.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1", category: "BILLING", subject: "Top-up DP-7K3M" } }));
  });
});

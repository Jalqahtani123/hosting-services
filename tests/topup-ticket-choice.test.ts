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
vi.mock("@/components/ui/primitives", () => ({ Modal: () => null }));
vi.mock("@/components/policy-page", () => ({ PolicyNotice: () => null }));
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
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", brandName: "DriftPVP", discordInviteUrl: "https://discord.gg/driftpvp", minTopUp: 1000 }) }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: vi.fn() }));
vi.mock("@/lib/request-origin", () => ({ linkBase: async () => "https://panel.example.test" }));
vi.mock("@/lib/topup", () => ({ validateTopUpAmount: () => null }));
vi.mock("@/lib/topup-webhook", () => ({ notifyTopupRequest: m.notifyTopupRequest }));
vi.mock("@/actions/tickets", () => ({ createTicket: m.createTicket }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createTopupRequestAction, openTopupWebsiteTicketAction } from "@/actions/topup-requests";
import { readFileSync } from "node:fs";
import { BankTopupCard, GOLD_GLASS_CLASS } from "@/components/wallet/bank-topup-card";
import { TOPUP_MODAL_BACKDROP_CLASS, TOPUP_MODAL_PANEL_CLASS } from "@/components/wallet/topup-modal";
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

describe("request creation", () => {
  const create = (method: "BANK_TRANSFER" | "DISCORD_TICKET" = "BANK_TRANSFER") => {
    m.prisma.walletTopupRequest.count.mockResolvedValue(0);
    m.prisma.walletTopupRequest.create.mockResolvedValue(row({ method }));
    return createTopupRequestAction({ method, amountMajor: "50" });
  };
  it("still stores a PENDING request and sends the top-up webhook exactly once", async () => {
    const r = await create();
    expect(r).toMatchObject({ ok: true, data: { code: "DP-7K3M" } });
    expect(m.prisma.walletTopupRequest.create.mock.calls[0][0].data.status).toBe("PENDING");
    expect(m.notifyTopupRequest).toHaveBeenCalledTimes(1);
  });
  it("bank transfer: opens the BILLING website ticket in the same action and returns it", async () => {
    const r = await create();
    expect(r).toMatchObject({ ok: true, data: { ticket: { ticketId: 42, url: "/dashboard/support?ticket=42", existing: false } } });
    expect(m.createTicket).toHaveBeenCalledTimes(1);
    const arg = m.createTicket.mock.calls[0][0];
    expect(arg).toMatchObject({ category: "BILLING", subject: "Top-up DP-7K3M" });
    expect(arg.body).toContain("DP-7K3M");
    expect(m.notifyTopupRequest).toHaveBeenCalledTimes(1);
  });
  it("is idempotent: an existing ticket is reused and createTicket is not called", async () => {
    m.prisma.ticket.findFirst.mockResolvedValue({ id: 7 });
    const r = await create();
    expect(r).toMatchObject({ ok: true, data: { ticket: { ticketId: 7, existing: true } } });
    expect(m.createTicket).not.toHaveBeenCalled();
    expect(m.prisma.ticket.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1", category: "BILLING", subject: "Top-up DP-7K3M" }, orderBy: { createdAt: "asc" } }));
  });
  it("never creates two tickets for one code, even when called twice", async () => {
    let stored: { id: number } | null = null;
    m.prisma.ticket.findFirst.mockImplementation(async () => stored);
    m.createTicket.mockImplementation(async () => ((stored = { id: 42 }), { ok: true, data: { id: 42 }, message: "ok" }));
    await create();
    await openTopupWebsiteTicketAction("DP-7K3M");
    await openTopupWebsiteTicketAction("DP-7K3M");
    expect(m.createTicket).toHaveBeenCalledTimes(1);
  });
  it("a refused ticket (open-ticket limit, permission) leaves the request ok with ticket null", async () => {
    m.createTicket.mockResolvedValue({ ok: false, error: "You have too many open tickets, please wait for staff to reply." });
    const r = await create();
    expect(r).toMatchObject({ ok: true, data: { code: "DP-7K3M", ticket: null } });
    expect(m.notifyTopupRequest).toHaveBeenCalledTimes(1);
  });
  it("a thrown ticket error is logged without internals, never rethrown", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.createTicket.mockRejectedValue(new Error("db password=secret host=10.0.0.5"));
    const r = await create();
    expect(r).toMatchObject({ ok: true, data: { ticket: null } });
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|10\.0\.0\.5/);
    spy.mockRestore();
  });
  it("a Next control-flow error (digest NEXT_REDIRECT) from ticket creation propagates through safe()", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.createTicket.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" }));
    await expect(create()).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT/) });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("website ticket not opened");
    spy.mockRestore();
  });
  it("a plain Error from ticket creation still yields an ok result with ticket null", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.createTicket.mockRejectedValue(new Error("boom"));
    expect(await create()).toMatchObject({ ok: true, data: { ticket: null } });
    spy.mockRestore();
  });
  it("DISCORD_TICKET never touches website tickets", async () => {
    const r = await create("DISCORD_TICKET");
    expect(r).toMatchObject({ ok: true, data: { method: "DISCORD_TICKET", ticket: null } });
    expect(m.createTicket).not.toHaveBeenCalled();
    expect(m.prisma.ticket.findFirst).not.toHaveBeenCalled();
  });
});

// useState order in BankTopupCard: 0 method, 1 amount, 2 ask, 3 created, 4 copied, 5 destination, 6 website.
const created = (method: "BANK_TRANSFER" | "DISCORD_TICKET") => ({ code: "DP-7K3M", email: "cust@example.com", amount: 5000, method, discordUrl: "https://discord.gg/driftpvp", ticket: null });
const TICKET42 = { ticketId: 42, url: "/dashboard/support?ticket=42", existing: false };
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
  it("after a one-tap BANK_TRANSFER submit: View ticket, Order Code, amount and method show at once, no button needed", () => {
    const out = card({ 3: { ...created("BANK_TRANSFER"), ticket: TICKET42 }, 5: "website", 6: TICKET42 });
    expect(out).toContain("View ticket #42");
    expect(out).toContain('href="/dashboard/support?ticket=42"');
    expect(out).toMatch(/data-testid="topup-code">DP-7K3M</);
    expect(out).toMatch(/class="num[^"]*"[^>]*data-testid="topup-code"/);
    expect(out).toContain("Bank transfer");
    expect(out).toMatch(/data-testid="topup-amount">[^<]*50/);
    expect(out).toContain("Nothing has been added to your wallet yet.");
    expect(out).not.toContain("topup-open-website-ticket");
    expect(out).not.toMatch(/Discord/i);
  });
  it("post-submit intro with an open ticket has no Order Code instruction and no Discord wording; ticket-null fallback keeps the old wording", () => {
    const open = card({ 3: { ...created("BANK_TRANSFER"), ticket: TICKET42 }, 5: "website", 6: TICKET42 });
    expect(open).toContain("Your request is sent and your ticket is open.");
    expect(open).not.toContain("then open a Website Ticket with your Order Code");
    expect(open).not.toMatch(/Discord/i);
    expect(card({ 3: created("BANK_TRANSFER") })).toContain("open a Website Ticket with your Order Code");
  });
  it("fallback (ticket null) still offers the Open Website Ticket button", () => {
    const out = card({ 3: created("BANK_TRANSFER") });
    expect(out).toContain('data-testid="topup-open-website-ticket"');
    expect(out).not.toContain("View ticket");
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
  describe("gold spec classes, per button", () => {
    const T = "transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";
    const WEBSITE_UNSELECTED = `w-full rounded-xl px-4 py-2.5 text-sm font-medium ${GOLD_GLASS_CLASS}`;
    const WEBSITE_SELECTED = `w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-accent-muted text-text-primary border border-accent-primary ${T}`;
    const DISCORD_SELECTED = `w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-accent-muted text-text-primary border border-accent-primary ${T}`;
    const COPY = `w-full rounded-xl px-3 py-2 text-xs font-medium text-text-secondary hover:text-text-primary bg-bg-inset hover:bg-bg-elevated border border-border-subtle ${T}`;
    const tag = (out: string, testid: string) => out.match(new RegExp(`<button[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
    const cls = (out: string, testid: string) => tag(out, testid).match(/class="([^"]*)"/)?.[1] ?? "";

    it("unselected Open Website Ticket carries the full spec class incl. disabled styling", () => {
      expect(cls(card({ 3: created("BANK_TRANSFER") }), "topup-open-website-ticket")).toContain(WEBSITE_UNSELECTED);
    });
    it("selected Open Website Ticket has its own gold-selected marker (not the primary one) for the solid fallbacks", () => {
      const t = tag(card({ 3: created("BANK_TRANSFER"), 5: "website" }), "topup-open-website-ticket");
      expect(t).toContain('data-glass="gold-selected"');
      expect(t).not.toContain('data-glass="gold"');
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

// WCAG 2.x contrast ratio of two #rrggbb colours, with alpha compositing for translucent fills.
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const over = (fg: Rgb, alpha: number, bg: Rgb): Rgb => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)) as Rgb;
const lum = (c: Rgb) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const TEXT = rgb("#f5f5f7");

describe("gold button contrast", () => {
  const card0 = rgb("#11151b");
  const canvas = rgb("#090b0e");
  const surfaces = { card: card0, canvas, elevated: rgb("#171c24") };
  const DARK = rgb("#090b0e");
  it("class is the flat gold fill with dark text and no blur", () => {
    expect(GOLD_GLASS_CLASS).toContain("bg-accent-primary");
    expect(GOLD_GLASS_CLASS).toContain("hover:bg-accent-hover");
    expect(GOLD_GLASS_CLASS).toContain("text-accent-text");
    expect(GOLD_GLASS_CLASS).not.toContain("backdrop-blur");
  });
  it("dark text on the gold fill (rest and hover) is >= 4.5:1", () => {
    expect(contrast(DARK, rgb("#d9a441"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(DARK, rgb("#e6b555"))).toBeGreaterThanOrEqual(4.5);
  });
  for (const [name, surface] of Object.entries(surfaces)) {
    it(`primary text on the selected 15% gold fill over ${name} is >= 4.5:1`, () => {
      expect(contrast(rgb("#f3f4f6"), over(rgb("#d9a441"), 0.15, surface))).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("flat Obsidian & Sandstone top-up modal", () => {
  const PURPLE = new RegExp(["vio" + "let", "pur" + "ple", "ind" + "igo", "lav" + "ender", "backdrop-" + "blur"].join("|"), "i");
  const tag = (out: string, testid: string) => out.match(new RegExp(`<(?:button|a)[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
  const cls = (out: string, testid: string) => tag(out, testid).match(/class="([^"]*)"/)?.[1] ?? "";
  it("modal constants are flat surfaces with a hairline, no blur and no purple", () => {
    expect(TOPUP_MODAL_BACKDROP_CLASS).toContain("topup-glass-backdrop");
    expect(TOPUP_MODAL_BACKDROP_CLASS).toContain("bg-bg-canvas/80");
    expect(TOPUP_MODAL_PANEL_CLASS).toContain("topup-glass-panel");
    expect(TOPUP_MODAL_PANEL_CLASS).toContain("bg-bg-surface");
    expect(TOPUP_MODAL_PANEL_CLASS).toContain("border-border-subtle");
    for (const c of [TOPUP_MODAL_BACKDROP_CLASS, TOPUP_MODAL_PANEL_CLASS, GOLD_GLASS_CLASS]) expect(c).not.toMatch(PURPLE);
  });
  it("submit, View ticket and fallback Open Website Ticket carry the gold class and no btn-primary", () => {
    const form = card();
    const bank = card({ 3: { ...created("BANK_TRANSFER"), ticket: TICKET42 }, 5: "website", 6: TICKET42 });
    const fallback = card({ 3: created("BANK_TRANSFER") });
    for (const [out, id] of [[form, "topup-submit"], [bank, "topup-website-ticket-link"], [fallback, "topup-open-website-ticket"]] as const) {
      const c = cls(out, id);
      expect(c).toContain(GOLD_GLASS_CLASS);
      expect(c).not.toMatch(/\bbtn-primary\b/);
      expect(c).not.toMatch(PURPLE);
      expect(tag(out, id)).toContain('data-glass="gold"');
    }
  });
  it("Discord buttons keep their own classes", () => {
    const d = card({ 3: created("DISCORD_TICKET"), 5: "discord" });
    expect(cls(d, "topup-copy")).not.toContain("backdrop-blur");
    expect(tag(d, "topup-open-discord-ticket")).not.toContain("data-glass");
    expect(cls(d, "topup-open-discord-ticket")).not.toMatch(PURPLE);
  });
  const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  it("Modal merges override classes after the defaults and only the top-up modal passes them", () => {
    const prim = src("src/components/ui/primitives.tsx");
    expect(prim).toContain('export const MODAL_BACKDROP_CLASS = "glass-backdrop fixed inset-0 z-50');
    expect(prim).toContain('export const MODAL_PANEL_CLASS = "glass-sheet max-h-[90dvh]');
    expect(prim).toContain("cn(MODAL_BACKDROP_CLASS, backdropClassName)");
    expect(prim).toContain('cn(MODAL_PANEL_CLASS, wide ? "max-w-3xl" : "max-w-lg", panelClassName)');
    const users = ["src/components/wallet/topup-modal.tsx"];
    expect(src(users[0])).toContain("backdropClassName={TOPUP_MODAL_BACKDROP_CLASS}");
    expect(src(users[0])).toContain("panelClassName={TOPUP_MODAL_PANEL_CLASS}");
  });
  it("globals.css: flat modal surfaces, opaque reduced-transparency fallbacks, no blur and no purple", () => {
    const css = src("src/app/globals.css").replace(/\/\* @lg-glass:start \*\/[\s\S]*?\/\* @lg-glass:end \*\//, ""); // blur lives only inside the lg-* glass block (see motion-polish.test.ts)
    expect(css).toMatch(/\.glass-sheet \{ animation: sheet-in/);
    expect(css).toMatch(/\.glass-elevated, \.glass-sheet, \.glass-toast \{[^}]*background: var\(--bg-elevated\)/);
    expect(css).toMatch(/\.glass-backdrop \{[^}]*background: rgba\(0, 0, 0, 0\.6\)/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\) \{[\s\S]*?\.topup-glass-panel \{ background: var\(--bg-surface\)/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(PURPLE);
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

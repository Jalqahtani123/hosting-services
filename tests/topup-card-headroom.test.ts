import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/use-action", () => ({ useAction: () => ({ run: vi.fn(), pending: false }) }));
vi.mock("@/actions/topup-requests", () => ({ createTopupRequestAction: vi.fn(), openTopupWebsiteTicketAction: vi.fn() }));
vi.mock("@/components/time-ago", () => ({ TimeAgo: () => null }));

import { BankTopupCard, type RecentTopup } from "@/components/wallet/bank-topup-card";
import { DICT } from "@/lib/i18n-dict";
import { DISCORD_VERIFICATION_NOTE, TOPUP_METHOD_LABEL } from "@/lib/topup-request";

type Props = Partial<Parameters<typeof BankTopupCard>[0]>;
const render = (p: Props = {}) => renderToStaticMarkup(createElement(BankTopupCard, { currency: "QAR", minTopUp: 1000, recent: [], ...p }));
const recent: RecentTopup[] = [
  { id: "1", code: "DP-AAAA", amount: 5000, method: "BANK_TRANSFER", status: "PENDING", createdAt: "2026-01-01T00:00:00Z", ticketId: 3 },
  { id: "2", code: "DP-BBBB", amount: null, method: "DISCORD_TICKET", status: "APPROVED", createdAt: "2026-01-01T00:00:00Z" },
];
const FULL: Props = { presets: [10, 50], recent, initialAmount: 20 };

describe("headroom line (English)", () => {
  it("is absent without props or without a cap", () => {
    expect(render()).not.toContain("topup-headroom");
    expect(render({ balance: 4000 })).not.toContain("topup-headroom");
    expect(render({ balance: 4000, maxWalletCap: null })).not.toContain("topup-headroom");
    expect(render({ maxWalletCap: 10000 })).not.toContain("topup-headroom");
    expect(render({ balance: 4000, maxWalletCap: null })).toBe(render());
  });
  it("shows the neutral line with the room left", () => {
    const out = render({ balance: 4000, maxWalletCap: 10000 });
    expect(out).toContain('data-testid="topup-headroom"');
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain("You can add up to 60 QAR before your wallet reaches its 100 QAR limit.");
    expect(out).not.toContain("aria-invalid");
  });
  it("describedby ids all resolve to elements", () => {
    const out = render({ balance: 4000, maxWalletCap: 10000 });
    const ids = /aria-describedby="([^"]+)"/.exec(out)![1].split(" ");
    expect(ids).toEqual(["topup-headroom", "topup-hint"]);
    for (const id of ids) expect(out).toContain(`id="${id}"`);
    expect(/aria-describedby="([^"]+)"/.exec(render())![1]).toBe("topup-hint");
  });
  it("starts in the over state when the pre-filled amount exceeds the room", () => {
    const out = render({ balance: 4000, maxWalletCap: 10000, initialAmount: 80 });
    expect(out).toContain("That is more than your wallet can hold right now. You can add up to 60 QAR.");
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain("text-status-pending");
    expect(out).toContain('data-testid="topup-submit"');
    expect(out).not.toMatch(/data-testid="topup-submit"[^>]*disabled/);
    expect(render({ balance: 4000, maxWalletCap: 10000, initialAmount: 60 })).toContain("You can add up to 60 QAR before");
  });
  it("shows the full message at the cap", () => {
    const out = render({ balance: 12000, maxWalletCap: 10000 });
    expect(out).toContain("Your wallet is at its 100 QAR limit. Contact support to raise it.");
    expect(out).not.toContain("You can add up to");
  });
  it("never mentions Discord in the bank view", () => {
    const out = render({ balance: 4000, maxWalletCap: 10000 });
    expect(out.replace(/<button[^>]*topup-method-DISCORD_TICKET[^>]*>.*?<\/button>/, "")).not.toMatch(/Discord/i);
  });
});

describe("language", () => {
  it("English output is identical for undefined and en", () => {
    expect(render({ ...FULL, lang: "en" })).toBe(render(FULL));
    expect(render({ ...FULL, balance: 4000, maxWalletCap: 10000, lang: "en" })).toBe(render({ ...FULL, balance: 4000, maxWalletCap: 10000 }));
    expect(render(FULL)).not.toContain("dir=");
  });
  it("Arabic renders RTL with Arabic copy and no leftover English UI sentences", () => {
    const out = render({ ...FULL, embedded: true, balance: 4000, maxWalletCap: 10000, lang: "ar" });
    expect(out).toContain('dir="rtl"');
    expect(out).toContain('lang="ar"');
    for (const k of ["topup.ask", "topup.quick", "topup.submit", "topup.hint.bank", "topup.recent", "topup.method.BANK_TRANSFER", "topup.method.DISCORD_TICKET"]) {
      expect(out).toContain(DICT[k].ar);
    }
    for (const en of ["Request top-up", "Quick amounts", "Ask in ticket", "Your recent requests", "Not sure about the amount", "Method", "Minimum", "Order Code", "To be agreed in the ticket", "Approved", "Pending", "You can add up to"]) {
      expect(out, en).not.toContain(en);
    }
    expect(out).toContain('<bdi dir="ltr">50 QAR</bdi>');
    expect(out).toContain('<bdi dir="ltr">DP-AAAA</bdi>');
    expect(out).toContain("تمت الموافقة");
    expect(render({ recent: [{ ...recent[0], status: "REJECTED" }], lang: "ar" })).toContain("تم الرفض");
    expect(render({ recent: [recent[0]] })).toContain('<span class="num font-medium text-text-primary">DP-AAAA</span>');
    expect(out).toContain('<bdi dir="ltr">60 QAR</bdi>');
    expect(out).toContain('<bdi dir="ltr">100 QAR</bdi>');
    expect(out).toContain(DICT["topup.headroom.ok"].ar.split("{headroom}")[0]);
    for (const id of ["topup-form", "topup-presets", "topup-amount-input", "topup-submit", "topup-recent", "bank-topup", "topup-headroom", "topup-method-BANK_TRANSFER", "topup-preset-ask"]) expect(out).toContain(`data-testid="${id}"`);
  });
  it("Arabic over and full variants", () => {
    expect(render({ balance: 4000, maxWalletCap: 10000, initialAmount: 80, lang: "ar" })).toContain("هذا المبلغ أكبر مما تستوعبه محفظتك حالياً");
    expect(render({ balance: 10000, maxWalletCap: 10000, lang: "ar" })).toContain("وصلت محفظتك إلى حدها البالغ");
  });
  it("dictionary stays in step with the shared English labels", () => {
    expect(DICT["topup.discordNote"].en).toBe(DISCORD_VERIFICATION_NOTE);
    expect(DICT["topup.method.BANK_TRANSFER"].en).toBe(TOPUP_METHOD_LABEL.BANK_TRANSFER);
    expect(DICT["topup.method.DISCORD_TICKET"].en).toBe(TOPUP_METHOD_LABEL.DISCORD_TICKET);
    for (const [k, v] of Object.entries(DICT)) if (k.startsWith("topup.")) expect(v.ar.length, k).toBeGreaterThan(0);
  });
});

import { describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The Modal renders through a portal into document.body, which doesn't exist on the server: render its children inline.
vi.mock("@/components/ui/primitives", () => ({
  Modal: ({ open, title, children }: { open: boolean; title: string; children: ReactNode }) => (open ? createElement("div", { role: "dialog", "aria-label": title }, children) : null),
}));
vi.mock("@/components/ui/use-action", () => ({ useAction: () => ({ run: vi.fn(), pending: false }) }));
vi.mock("@/actions/topup-requests", () => ({ createTopupRequestAction: vi.fn() }));
vi.mock("@/components/time-ago", () => ({ TimeAgo: () => null }));
vi.mock("@/components/policy-page", () => ({ PolicyNotice: () => createElement("p", { "data-testid": "policy" }, "policy") }));

import { TopUpModal, TOPUP_PRESETS, type TopUpConfig } from "@/components/wallet/topup-modal";

const config: TopUpConfig = { currency: "QAR", minTopUp: 1000, gateways: ["STRIPE", "SKIPCASH"], maxWalletCap: null, maxOrderAmount: null, balance: 0, sandbox: true };
const html = (extra: Partial<Parameters<typeof TopUpModal>[0]> = {}) => renderToStaticMarkup(createElement(TopUpModal, { open: true, onClose: () => {}, config, ...extra }));

describe("Add funds modal", () => {
  it("has no Stripe sandbox banner or online checkout buttons, even when gateways and sandbox are configured", () => {
    const out = html();
    expect(out).not.toMatch(/sandbox|demo mode|test payments/i);
    expect(out).not.toContain("sandbox-badge");
    expect(out).not.toMatch(/data-testid="(pay|gateway)-/);
    expect(out).not.toMatch(/Apple Pay|Google Pay|Stripe|SkipCash/i);
    expect(out).not.toMatch(/>Pay \d/);
  });

  it("renders the Bank transfer / Discord ticket request flow inside the modal", () => {
    const out = html();
    expect(out).toContain('aria-label="Add funds to your wallet"');
    expect(out).toContain('data-testid="topup-modal"');
    expect(out).toContain('data-testid="bank-topup"');
    expect(out).toContain('data-testid="topup-method-BANK_TRANSFER"');
    expect(out).toContain('data-testid="topup-method-DISCORD_TICKET"');
    expect(out).toContain("Request top-up");
    expect(out).toContain('data-testid="policy"');
  });

  it("offers the 10 / 25 / 50 / 100 / 250 presets, a custom amount and Ask in ticket", () => {
    expect(TOPUP_PRESETS).toEqual([10, 25, 50, 100, 250]);
    const out = html();
    for (const p of TOPUP_PRESETS) expect(out).toContain(`data-testid="topup-preset-${p}"`);
    expect(out).toContain('data-testid="topup-amount-input"');
    expect(out).toContain('data-testid="topup-preset-ask"');
  });

  it("pre-fills the amount missing at checkout", () => {
    expect(html({ initialAmount: 37 })).toContain('value="37"');
  });

  it("renders nothing when closed", () => {
    expect(html({ open: false })).toBe("");
  });

  it("the modal source no longer references the Stripe/SkipCash checkout endpoints", () => {
    const src = readFileSync(join(__dirname, "../src/components/wallet/topup-modal.tsx"), "utf8");
    expect(src).not.toMatch(/api\/payments|SandboxBadge|window\.location/);
  });
});

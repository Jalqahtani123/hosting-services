import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { READONLY_TABS } from "@/lib/demo-readonly";

vi.mock("@/actions/security", () => ({ confirmTwoFactor: vi.fn(), disableTwoFactor: vi.fn(), regenerateBackupCodes: vi.fn(), revokeOtherSessions: vi.fn(), revokeSession: vi.fn(), startTwoFactorSetup: vi.fn() }));
vi.mock("@/actions/auth", () => ({ loginWithProvider: vi.fn() }));
vi.mock("@/components/ui/use-action", () => ({ useAction: () => ({ run: vi.fn(), pending: false }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/ui/primitives", () => ({ CopyButton: () => null }));
vi.mock("@/components/time-ago", () => ({ TimeAgo: () => null }));

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("demo Arabic polish", () => {
  it("stat sub-labels keep the page direction and isolate only the number and unit", () => {
    const src = read("src/components/demo/demo-chrome.tsx");
    expect(src).toContain('<bdi dir="ltr">{max}</bdi>');
    expect(src).not.toContain('dir="ltr">{limitLabel}');
    expect(src).toContain("whitespace-nowrap");
  });
  it("billing amounts use a translated currency format", () => {
    expect(translate("ar", "demo.ro.money", { amount: "60" })).toBe("60 ر.ق");
    expect(translate("en", "demo.ro.money", { amount: "60" })).toBe("60 QAR");
    expect(DICT["demo.ro.money"]).toBeDefined();
    expect(JSON.stringify(READONLY_TABS.billing)).not.toContain("QAR");
  });
  it("the doctor steps list isolates its numerals so RTL reads '1.'", () => {
    expect(read("src/components/panel/diagnosis-view.tsx")).toContain("before:[unicode-bidi:isolate]");
  });
});

describe("polish pins", () => {
  it("admin wallet buttons are sentence case", () => {
    const src = read("src/components/admin/user-manager.tsx");
    expect(src).toContain("Add credit");
    expect(src).toContain("Deduct credit");
    expect(src).not.toMatch(/Add Credit|Deduct Credit/);
  });
  it("tab strips fade at the clipped edge", () => {
    expect(read("src/components/ui/primitives.tsx")).toContain("<FadeScroller");
  });
  it("touch sizing uses the coarse variant", () => {
    expect(read("src/components/panel/schedule-builder.tsx")).toContain("coarse:min-w-11");
    expect(read("src/components/panel/console-pro.tsx")).toContain("min-h-8 coarse:min-h-11 coarse:min-w-11");
  });
});

describe("account sessions list", async () => {
  const { AccountSecurity, SESSION_PREVIEW } = await import("@/components/account-security");
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, userAgent: "Mozilla/5.0 Chrome/120 Windows", ip: null, createdAt: "2026-01-01T00:00:00Z", lastSeenAt: "2026-01-02T00:00:00Z", current: i === 0 }));
  const html = (n: number) => renderToStaticMarkup(createElement(AccountSecurity, { totpEnabled: false, backupLeft: 0, sessions: mk(n), discord: { enabled: false, linked: false } }));
  it("caps the list and offers a disclosure for the rest", () => {
    const h = html(20);
    expect((h.match(/<li /g) ?? []).length).toBe(SESSION_PREVIEW);
    expect(h).toContain("Show all 20 sessions");
    expect(h).toContain('aria-expanded="false"');
  });
  it("shows no disclosure for a short list, and labels each sign-out button", () => {
    const h = html(3);
    expect(h).not.toContain("sessions-toggle");
    expect(h).toContain("Sign out session: Chrome on Windows, last active");
  });
});

describe("render semantics", async () => {
  const { Tabs } = await vi.importActual<typeof import("@/components/ui/primitives")>("@/components/ui/primitives");
  const { DiagnosisSteps } = await import("@/components/panel/diagnosis-view");
  it("Tabs keeps tablist/tab roles and an inert aria-hidden fade", () => {
    const h = renderToStaticMarkup(createElement(Tabs, { tabs: [{ id: "a", label: "A" }, { id: "b", label: "B" }], value: "a", onChange: () => {} }));
    expect(h).toContain('role="tablist"');
    expect((h.match(/role="tab"/g) ?? []).length).toBe(2);
    expect(h).toContain('aria-selected="true"');
    expect(h).toContain('aria-selected="false"');
    const fades = h.match(/<span aria-hidden[^>]*>/g) ?? [];
    expect(fades.length).toBe(2);
    for (const f of fades) expect(f).toContain("pointer-events-none");
  });
  it("DiagnosisSteps renders a list with explicit list semantics", () => {
    const d = { id: "oom", steps: [{ id: "s1" }, { id: "s2" }] } as never;
    const h = renderToStaticMarkup(createElement(DiagnosisSteps, { d }));
    expect(h).toContain('<ol role="list"');
    expect((h.match(/<li /g) ?? []).length).toBeGreaterThanOrEqual(1);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("round 2 coarse-pointer targets (classes only, desktop unchanged)", () => {
  it("PolicyNotice links and the policy page nav get 44px coarse targets", () => {
    const s = read("src/components/policy-page.tsx");
    expect(s).toContain("coarse:gap-y-0");
    expect(s.match(/coarse:min-h-11/g)?.length).toBe(1);
    const notice = s.slice(s.indexOf("export function PolicyNotice"));
    expect(notice).not.toContain("coarse:inline-flex");
  });
  it("store layout footer links keep the coarse floor", () => {
    const s = read("src/app/(store)/layout.tsx");
    expect(s.match(/coarse:min-h-11/g)?.length).toBeGreaterThanOrEqual(8);
  });
  it("console quick chips are 44px on touch and still wrap", () => {
    const s = read("src/components/panel/console-pro.tsx");
    expect(s).toContain("min-h-8 coarse:min-h-11 coarse:min-w-11");
    expect(s).toContain("flex flex-wrap items-center gap-1.5");
  });
  it("admin toggles and icon buttons have coarse hit areas", () => {
    expect(read("src/components/ui/primitives.tsx")).toMatch(/glass-switch touch-target relative/);
    const a = read("src/components/admin/appearance-builder.tsx");
    expect(a).toContain("coarse:min-h-11 coarse:min-w-11 rounded-lg px-2 py-1");
    expect(a.match(/rounded p-1 coarse:inline-flex coarse:min-h-11 coarse:min-w-11/g)?.length).toBe(3);
    expect(a).not.toContain("touch-target");
    const p = read("src/components/admin/preset-builder.tsx");
    expect(p).toContain("coarse:min-h-11 coarse:min-w-11 rounded-lg px-2 py-0.5");
    expect(p.match(/rounded p-1 coarse:inline-flex coarse:min-h-11 coarse:min-w-11/g)?.length).toBe(3);
    expect(p).not.toContain("touch-target");
    expect(p).toContain("overflow-y-auto overflow-x-hidden");
    expect(read("src/components/admin/plan-formula.tsx")).toContain("touch-target relative");
  });
  it("uptime bars keep a 44px coarse hit area via ::after without changing the bar", () => {
    const s = read("src/components/status/uptime-bars.tsx");
    expect(s).toContain("h-9");
    expect(s).toContain("coarse:after:-inset-y-1");
    expect(s).toContain("onFocus");
  });
  it("RAM tick shortcut buttons are never enlarged", () => {
    const s = read("src/components/order/ram-picker.tsx");
    expect(s).not.toMatch(/tabIndex=\{-1\}[^>]*coarse:/);
  });
  it("each session sign-out button has a unique accessible label", () => {
    const s = read("src/components/account-security.tsx");
    expect(s).toContain("aria-label={`Sign out session: ${device(s.userAgent)}, last active ${dateTime(s.lastSeenAt)}`}");
  });
  it("overlays sit above the app header", () => {
    expect(read("src/components/app-shell.tsx")).toContain("sticky top-0 z-30");
    expect(read("src/components/ui/primitives.tsx")).toContain("fixed inset-0 z-50 overflow-hidden");
  });
});

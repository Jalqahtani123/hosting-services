import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: vi.fn() }) }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICT, DEFAULT_SECTION_AR, localizeRegion, localizeSections, translate } from "@/lib/i18n-dict";
import { defaultSectionProps } from "@/lib/sections";
import { MobileMenu } from "@/components/storefront/mobile-menu";
import { waitForLang } from "@/lib/wait-for-lang";
import { pickRestoreTarget } from "@/components/ui/restore-focus";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("storefront mobile menu", () => {
  const menu = read("src/components/storefront/mobile-menu.tsx");
  const layout = read("src/app/(store)/layout.tsx");
  it("is a modal dialog with the shared focus trap, labelled hamburger and 44px targets", () => {
    expect(menu).toContain("useFocusTrap(open, box, close)");
    expect(menu).toContain('role="dialog" aria-modal="true"');
    expect(menu).toContain("aria-expanded={open}");
    expect(menu).toContain("aria-controls={open ? panelId : undefined}");
    expect(menu).toContain("h-11 w-11");
    expect(menu).toContain("lg:hidden");
    expect(menu).toContain("useEffect(() => setOpen(false), [pathname])");
    expect(menu).toContain('rel="noopener noreferrer"');
    expect(menu).toContain("discordUrl && (");
  });
  it("uses logical properties only and is mounted in the store header", () => {
    expect(menu).not.toMatch(/\b(?:left|right|ml|mr|pl|pr)-[0-9\[]/);
    expect(menu).not.toMatch(/(?:^|[\s"])(?:text-left|text-right)\b/);
    expect(layout).toContain("<MobileMenu lang={lang}");
  });
  it("has EN and AR strings", () => {
    for (const k of ["nav.menu", "nav.menu.open", "nav.menu.close", "nav.menu.title"]) {
      expect(DICT[k].en).toBeTruthy();
      expect(DICT[k].ar).toBeTruthy();
    }
  });
});

describe("mobile menu SSR (closed)", () => {
  it("renders a labelled collapsed lg:hidden button and no dialog", () => {
    const html = renderToStaticMarkup(createElement(MobileMenu, { lang: "en", discordUrl: "https://discord.gg/x", signedIn: false }));
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Open menu"');
    expect(html).toContain("lg:hidden");
    expect(html).not.toContain("aria-controls");
    expect(html).not.toContain('role="dialog"');
    expect(renderToStaticMarkup(createElement(MobileMenu, { lang: "ar", discordUrl: null, signedIn: true }))).toContain('aria-label="فتح القائمة"');
  });
});

describe("language switch", () => {
  it("calls the action, then converges: poll, router.refresh() once, reload as last resort; never disabled", () => {
    const src = read("src/components/storefront/lang-switch.tsx");
    const i = (x: string) => src.indexOf(x);
    expect(i("await setLocale(target)")).toBeGreaterThan(-1);
    expect(i("await setLocale(target)")).toBeLessThan(i("    router.refresh();"));
    expect(i("    router.refresh();")).toBeLessThan(i("window.location.reload()"));
    expect(src).toContain('[data-storefront]")?.getAttribute("data-lang")');
    expect(src).not.toMatch(/document\.cookie|useTransition|startTransition|disabled=|aria-busy|documentElement/);
    expect(read("src/app/(store)/layout.tsx")).toContain("data-lang={lang} data-storefront");
  });
  it("waitForLang resolves when the target shows up, and false on timeout or cancel", async () => {
    vi.useFakeTimers();
    try {
      let cur = "en";
      const p = waitForLang("ar", () => cur, { timeoutMs: 800, intervalMs: 50 });
      await vi.advanceTimersByTimeAsync(120);
      cur = "ar";
      await vi.advanceTimersByTimeAsync(60);
      await expect(p).resolves.toBe(true);
      const t = waitForLang("ar", () => "en", { timeoutMs: 800, intervalMs: 50 });
      await vi.advanceTimersByTimeAsync(900);
      await expect(t).resolves.toBe(false);
      await expect(waitForLang("ar", () => "ar")).resolves.toBe(true);
      await expect(waitForLang("ar", () => "ar", { isCancelled: () => true })).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it("setLocale only accepts en or ar and writes the cookie getLocale reads", async () => {
    const set = vi.fn();
    vi.resetModules();
    vi.doMock("next/headers", () => ({ cookies: async () => ({ set }) }));
    const { setLocale } = await import("@/actions/locale");
    await setLocale("ar");
    await setLocale("en");
    await setLocale("fr");
    await setLocale("");
    await setLocale("AR");
    expect(set.mock.calls).toEqual([
      ["lang", "ar", { path: "/", maxAge: 31536000, sameSite: "lax" }],
      ["lang", "en", { path: "/", maxAge: 31536000, sameSite: "lax" }],
    ]);
    expect(read("src/lib/i18n.ts")).toContain('get("lang")');
    expect(read("src/actions/locale.ts").startsWith('"use server"')).toBe(true);
  });
});

describe("Arabic parity", () => {
  const faq = (items: { q: string; a: string }[]) => [{ id: "f", type: "FaqAccordion", visible: true, props: { title: "Frequently asked questions", items } }];
  it("localises FAQ per item: editing one item keeps the rest in Arabic", () => {
    const d = defaultSectionProps("FaqAccordion").items!;
    const edited = [{ q: "How do I pay?", a: "Custom answer" }, d[1], d[2]];
    const out = localizeSections(faq(edited), null, "ar")[0].props.items!;
    expect(out[0].a).toBe("Custom answer");
    expect(out[0].q).toBe(DEFAULT_SECTION_AR.FaqAccordion.items ? (DEFAULT_SECTION_AR.FaqAccordion.items as { q: string }[])[0].q : "");
    expect(out[1].q).toBe((DEFAULT_SECTION_AR.FaqAccordion.items as { q: string }[])[1].q);
    expect(out[2].a).toBe((DEFAULT_SECTION_AR.FaqAccordion.items as { a: string }[])[2].a);
  });
  it("keeps fully custom FAQ items and leaves English untouched", () => {
    const custom = [{ q: "My Q", a: "My A" }];
    expect(localizeSections(faq(custom), null, "ar")[0].props.items).toEqual(custom);
    const d = defaultSectionProps("FaqAccordion").items!;
    expect(localizeSections(faq(d), null, "en")[0].props.items).toEqual(d);
  });
  it("capacity banner subtitle and Discord CTA have Arabic defaults", () => {
    expect(DEFAULT_SECTION_AR.LiveCapacityBanner.subtitle).toBeTruthy();
    const cap = [{ id: "c", type: "LiveCapacityBanner", visible: true, props: defaultSectionProps("LiveCapacityBanner") }];
    expect(localizeSections(cap, null, "ar")[0].props.subtitle).toBe(DEFAULT_SECTION_AR.LiveCapacityBanner.subtitle);
    expect(read("src/components/storefront/sections.tsx")).toContain('tr(ctx, "cap.subtitle")');
    expect(read("src/components/storefront/sections.tsx")).toContain('s.props.buttonText || tr(ctx, "discord.join")');
  });
  it("localises only the default region string and keeps custom ones raw", () => {
    expect(localizeRegion("ar", "Doha, Qatar")).toBe("الدوحة، قطر");
    expect(localizeRegion("en", "Doha, Qatar")).toBe("Doha, Qatar");
    expect(localizeRegion("ar", "Frankfurt, DE")).toBe("Frankfurt, DE");
    expect(translate("ar", "region.dohaQatar")).toBe("الدوحة، قطر");
    const status = read("src/app/(store)/status/page.tsx");
    expect(status).toContain("localizeRegion(lang, n.region)");
    expect(status).toContain('<bdi dir="auto">{nodeLabel}</bdi>');
    expect(read("src/components/storefront/ltr-text.tsx")).toContain("localizeRegion(lang,");
  });
  it("promo bar text and code are bidi-isolated", () => {
    const src = read("src/components/storefront/promo-bar.tsx");
    expect(src).toContain('<bdi dir="auto">{text}</bdi>');
    expect(src).toContain('<bdi dir="ltr">{code}</bdi>');
  });
  it("Arabic hero title ends with an RLM so the full stop stays on the end side of PvP", () => {
    expect(String(DEFAULT_SECTION_AR.HeroBanner.title).endsWith("PvP.\u200F")).toBe(true);
  });
});

describe("plans carousel", () => {
  const src = read("src/components/storefront/plans-strip.tsx");
  it("has logical edge padding, scroll padding and an end fade that hides at sm", () => {
    expect(src).toContain("ps-4 pe-4 scroll-ps-4 scroll-pe-4");
    expect(src).toContain("sm:ps-0 sm:pe-0");
    expect(src).toContain("pointer-events-none");
    expect(src).toMatch(/plans-scroll-fade[^>]*sm:hidden/);
    expect(src).toContain("rtl:bg-gradient-to-r");
  });
});

describe("admin and wallet mobile layout", () => {
  it("command center renders before the forms", () => {
    const src = read("src/app/admin/page.tsx");
    expect(src.indexOf("<CommandCenter")).toBeLessThan(src.indexOf("<TopupRequestsCard"));
    expect(src.indexOf("<CommandCenter")).toBeLessThan(src.indexOf("<WalletCreditCard"));
    expect(src.indexOf("<CommandCenter")).toBeLessThan(src.indexOf("<DeployServerCard"));
  });
  it("support desk has a single h1 and a distinct section heading", () => {
    expect(read("src/app/admin/tickets/page.tsx")).toContain('<h1 className="sr-only">Support desk</h1>');
    expect(read("src/components/tickets/ticket-desk.tsx")).not.toContain('"Support desk"');
  });
  it("server board icon buttons carry the server name and toggles are aria-pressed", () => {
    const b = read("src/components/admin/server-board.tsx");
    for (const v of ["Start", "Restart", "Stop", "Edit", "Unsuspend", "Suspend", "Reinstall", "Terminate"]) expect(b).toContain(`aria-label={\`${v} \${s.name}\`}`);
    expect(b).toContain("aria-pressed={s.staffOnly}");
    expect(b).toContain("aria-label={`Staff only: ${s.name}`}");
    expect(b).toContain("aria-label={`Public status page: ${s.name}`}");
  });
  it("role buttons expose pressed state and a disabled reason", () => {
    const u = read("src/components/admin/user-manager.tsx");
    expect(u).toContain("aria-pressed={u.role === r}");
    expect(u).toContain("disabled:cursor-not-allowed disabled:opacity-50");
    expect(u).toContain("Only the admin can change roles");
    expect(u).toContain("You cannot change your own role");
    expect(u).toContain('data-testid="owner-lock"');
  });
  it("wallet ledger renders stacked cards below sm and the table from sm", () => {
    const w = read("src/app/dashboard/(main)/wallet/page.tsx");
    expect(w).toContain('data-testid="ledger-cards"');
    expect(w).toContain("sm:hidden");
    expect(w).toContain("hidden sm:table");
    expect(w).toMatch(/min-h-11 items-center[^>]*>Receipt/);
  });
});

describe("palette focus restore", () => {
  const el = (o: Partial<{ isConnected: boolean; offsetParent: unknown; disabled: boolean }> = {}) => ({ isConnected: true, offsetParent: {}, focus: () => {}, ...o });
  it("prefers the opener, then the first visible fallback, never nothing-visible", () => {
    const opener = el();
    const fb = el();
    expect(pickRestoreTarget([opener, fb])).toBe(opener);
    expect(pickRestoreTarget([el({ isConnected: false }), fb])).toBe(fb);
    expect(pickRestoreTarget([null, el({ offsetParent: null }), fb])).toBe(fb);
    expect(pickRestoreTarget([el({ disabled: true })])).toBeNull();
  });
  it("Enter is default-prevented and the focus restore is deferred past the key event", () => {
    expect(read("src/components/panel/command-palette.tsx")).toMatch(/e\.key === "Enter" && results\[i\]\) \{\s*e\.preventDefault\(\);\s*pick\(/);
    expect(read("src/components/global-chrome.tsx")).toMatch(/e\.key === "Enter" && flat\[i\]\) \{\s*e\.preventDefault\(\);\s*go\(/);
    expect(read("src/components/ui/restore-focus.ts")).toMatch(/setTimeout\(\(\) => \{[\s\S]*?\.focus\(\);\s*\}, 0\)/);
  });
  it("both palettes trap focus, are aria-modal and restore focus", () => {
    const g = read("src/components/global-chrome.tsx");
    const p = read("src/components/panel/command-palette.tsx");
    expect(g).toContain("useFocusTrap(true, box, onClose)");
    expect(g).toContain("useRestorePaletteFocus(true)");
    expect(g).toContain("data-palette-trigger");
    expect(g).toContain('aria-modal="true" aria-label="Command palette"');
    expect(p).toContain("useFocusTrap(open, box, onClose)");
    expect(p).toContain("useRestorePaletteFocus(open,");
    expect(p).toContain('aria-modal="true" aria-label="Search server tools"');
    expect(read("src/components/panel/left-rail.tsx")).toContain("data-palette-trigger");
  });
});

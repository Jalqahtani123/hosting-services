import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
// the sign-out button posts a server action that pulls in next-auth; the markup does not need it
vi.mock("@/actions/auth", () => ({ logout: async () => {} }));

import { DICT, translate } from "@/lib/i18n-dict";
import { APP_SHELL_DICT } from "@/lib/i18n-app-shell";
import { APP_DASH_DICT } from "@/lib/i18n-app-dash";
import { APP_PANEL_DICT } from "@/lib/i18n-app-panel";
import { APP_PANEL_TOOLS_DICT } from "@/lib/i18n-app-panel-tools";
import { APP_LEGAL_DICT } from "@/lib/i18n-app-legal";
import { LEGAL_PAGES, LEGAL_PROOF_KEYS } from "@/lib/legal-structure";
import { pageLang, resolveUiLang } from "@/lib/page-lang";
import { useToast, forwardToast, ToastProvider, toastPresentation } from "@/components/ui/toast";
import { localizeMessage } from "@/lib/error-i18n";
import { dateTime, shortDate, timeAgo } from "@/lib/utils";
import { buildCrumbs, localizeCrumbLabel, SEGMENT_LABEL_KEYS, TOOL_CRUMB_KEYS } from "@/lib/command-search";
import { I18nProvider, useT } from "@/components/i18n-provider";
import { StatusBadge } from "@/components/ui/status";
import { SemanticBadge } from "@/components/ui/badges";
import { SignOutButton } from "@/components/sign-out-button";
import { LegalBody } from "@/components/legal-body";
import { EnglishOnly } from "@/components/english-only";
import { TOOL_IDS } from "@/components/panel/tools";
import { ENGLISH_ONLY_PANEL_TOOLS, ENGLISH_ONLY_SECTIONS } from "@/components/english-only";
import { pluralCategory, pluralKey } from "@/lib/plural";
import { DELETION_REQUEST_TITLE } from "@/lib/deletion-request";
import { POLICY_UPDATED } from "@/components/policy-page";
import { trialBadgeParts, trialBadgeText } from "@/lib/trial";
import { planLines } from "@/lib/plan-summary";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const ARABIC = /[\u0600-\u06FF]/;
const NEW = { ...APP_SHELL_DICT, ...APP_DASH_DICT, ...APP_PANEL_DICT, ...APP_PANEL_TOOLS_DICT, ...APP_LEGAL_DICT };
/** Keys whose Arabic is deliberately a brand, a code or a number-only string. */
const SAME_ALLOWED = new Set(["crumb.crafty", "crumb.tool.bedrock", "crumb.tool.java", "dash.gs.w.motd.t", "dash.gs.w.tps.t", "dash.gs.w.vcpu.t"]);
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("Arabic dashboard: dictionary completeness", () => {
  it("every new key is in DICT with non-empty English and Arabic", () => {
    expect(Object.keys(NEW).length).toBeGreaterThan(700);
    for (const [k, e] of Object.entries(NEW)) {
      expect(DICT[k], k).toEqual(e);
      expect(e.en.trim(), `${k} en`).not.toBe("");
      expect(e.ar.trim(), `${k} ar`).not.toBe("");
    }
  });
  it("Arabic strings contain Arabic letters (brands and codes aside) and English / Arabic share their {placeholders}", () => {
    for (const [k, e] of Object.entries(NEW)) {
      if (!SAME_ALLOWED.has(k)) expect(ARABIC.test(e.ar), `${k} has no Arabic letters`).toBe(true);
      // singular / dual plural forms may spell the number out in words ("يوم واحد")
      if (/\.(one|two)$/.test(k) && !e.ar.includes("{n}")) continue;
      expect(placeholders(e.ar), k).toEqual(placeholders(e.en));
    }
  });
  it("no new key collides with an older key (the spread order must not hide a string)", () => {
    const seen = new Map<string, number>();
    for (const d of [APP_SHELL_DICT, APP_DASH_DICT, APP_PANEL_DICT, APP_PANEL_TOOLS_DICT, APP_LEGAL_DICT]) for (const k of Object.keys(d)) seen.set(k, (seen.get(k) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1)).toEqual([]);
  });
  it("every key the converted files ask for exists (static t('..') calls and the templated families)", () => {
    const files = ["src/app/layout.tsx", "src/components/app-shell.tsx", "src/components/global-chrome.tsx", "src/components/breadcrumbs.tsx", "src/components/account-forms.tsx", "src/components/account-security.tsx", "src/components/print-button.tsx", "src/components/sign-out-button.tsx", "src/components/time-ago.tsx", "src/components/dnd.tsx", "src/components/legal-body.tsx"];
    const walk = (d: string): string[] => readdirSync(join(process.cwd(), d)).flatMap((n) => { const p = `${d}/${n}`; return statSync(join(process.cwd(), p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });
    for (const d of ["src/components/dashboard", "src/components/panel", "src/components/wallet", "src/components/server", "src/app/dashboard", "src/components/ui"]) files.push(...walk(d));
    const missing: string[] = [];
    for (const f of files) {
      for (const m of read(f).matchAll(/\b(?:t|tr|rich|translate)\(\s*(?:lang,\s*)?"((?:dash|wallet|panel|legal|ui|shell|nav|crumb|palette|sc|status|badge|err|time|dnd)\.[A-Za-z0-9_.]+)"/g)) if (!DICT[m[1]]) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
    for (const id of TOOL_IDS) expect(DICT[`panel.tool.${id}`], id).toBeTruthy();
    for (const s of ["RUNNING", "STARTING", "STOPPING", "STOPPED", "INSTALLING", "CRASHED", "SUSPENDED"]) expect(DICT[`panel.status.${s}`], s).toBeTruthy();
    for (const s of ["RUNNING", "STARTING", "STOPPING", "INSTALLING", "STOPPED", "CRASHED", "SUSPENDED", "TERMINATED", "ONLINE", "MAINTENANCE", "OFFLINE", "OPEN", "PENDING", "RESOLVED", "CLOSED", "ACTIVE"]) expect(DICT[`status.${s}`], s).toBeTruthy();
    for (const k of SEGMENT_LABEL_KEYS) expect(DICT[`crumb.${k}`], k).toBeTruthy();
    for (const k of TOOL_CRUMB_KEYS) expect(DICT[`crumb.tool.${k}`], k).toBeTruthy();
    for (const ty of ["DEPOSIT", "SERVER_PURCHASE", "RENEWAL", "REFUND", "ADMIN_ADJUSTMENT", "UPGRADE", "REFERRAL_BONUS", "TRANSFER_OUT", "TRANSFER_IN"]) expect(DICT[`wallet.type.${ty}`], ty).toBeTruthy();
    for (const ty of ["DEPOSIT", "SERVER_PURCHASE", "RENEWAL", "REFUND", "ADMIN_ADJUSTMENT", "TRANSFER_OUT", "TRANSFER_IN", "UPGRADE", "REFERRAL_BONUS"]) expect(DICT[`dash.receipt.type.${ty}`], ty).toBeTruthy();
    for (const n of [1, 2, 3, 4]) expect(DICT[`dash.gs.step${n}.t`] && DICT[`dash.gs.step${n}.b`]).toBeTruthy();
    for (const w of ["console", "motd", "plugins", "tps", "vcpu", "backup", "force", "port", "owner", "nvme", "pack"]) expect(DICT[`dash.gs.w.${w}.t`] && DICT[`dash.gs.w.${w}.d`], w).toBeTruthy();
    for (const c of ["all", "errors", "warnings", "chat", "joins"]) expect(DICT[`panel.con.f.${c}`], c).toBeTruthy();
    for (const c of ["gameplay", "world", "network", "performance", "other"]) expect(DICT[`panel.props.cat.${c}`], c).toBeTruthy();
    for (const c of ["popular", "performance", "admin", "world", "modpacks"]) expect(DICT[`panel.addons.cat.${c}`], c).toBeTruthy();
    for (const c of ["READY", "CREATING", "RESTORING", "FAILED"]) expect(DICT[`panel.backups.st.${c}`], c).toBeTruthy();
  });
  it("keeps the English the existing guards pin", () => {
    expect(translate("en", "dash.del.title")).toBe("The owner has requested to delete your account");
    expect(translate("en", "wallet.addFunds")).toBe("Add funds / Top up");
    expect(translate("en", "legal.date")).toBe("15 December 2026");
    expect(translate("ar", "nav.wallet")).toBe("المحفظة");
  });
});

describe("Arabic dashboard: html lang / dir follow the language cookie", () => {
  const layout = read("src/app/layout.tsx");
  it("the root layout reads the locale through getLocale() (never cookies() itself) and sets <html lang dir>", () => {
    expect(layout).toContain('import { getLocale } from "@/lib/i18n"');
    expect(layout).toContain("getLocale()");
    expect(layout).toContain("<html lang={lang} dir={dir}");
    expect(layout).not.toContain("cookies");
    expect(layout).not.toContain('lang="en" dir="ltr"');
    expect(layout).toContain("<RootI18n cookieLang={cookieLang}>");
    expect(read("src/components/root-i18n.tsx")).toContain("<I18nProvider lang={lang}>");
  });
  it("getLocale maps the cookie to ar or en", () => {
    const src = read("src/lib/i18n.ts");
    expect(src).toContain('get("lang")?.value === "ar" ? "ar" : "en"');
  });
  it("the signed-in shells and the panel carry data-lang, dir and lang so the toast and the language switch converge on them", () => {
    expect(read("src/components/app-shell.tsx")).toContain('dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang}');
    expect(read("src/components/panel/server-panel.tsx")).toContain("dir={dir} lang={lang} data-lang={lang}");
    expect(read("src/app/dashboard/(main)/layout.tsx")).toContain("lang={lang}");
    expect(read("src/components/storefront/lang-switch.tsx")).toContain('[data-storefront], [data-lang]');
    expect(read("src/app/(store)/layout.tsx")).toContain("data-lang={lang} data-storefront");
  });
  it("admin stays English and left-to-right; the sign-in pages follow the language cookie", () => {
    const admin = read("src/app/admin/layout.tsx");
    expect(admin).toContain('<I18nProvider lang="en">');
    expect(admin).toContain('lang="en"');
    const auth = read("src/app/(auth)/layout.tsx");
    expect(auth).toContain("<I18nProvider lang={lang}>");
    expect(auth).toContain('dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang}');
    expect(auth).not.toContain('lang="en"');
  });
  it("the EN | AR switch is mounted in the dashboard chrome and keeps an accessible name in both languages", () => {
    expect(read("src/app/dashboard/(main)/layout.tsx")).toContain('<LangSwitch lang={lang} variant="app" />');
    const sw = read("src/components/storefront/lang-switch.tsx");
    expect(sw).toContain('"التبديل إلى العربية" : "Switch to English"');
    expect(sw).toContain("document.cookie = `lang=${target}");
  });
});

describe("Arabic dashboard: I18nProvider and useT", () => {
  const Probe = () => {
    const { t, lang, dir, rich } = useT();
    return createElement("p", { "data-lang": lang, dir }, [t("nav.wallet"), " | ", t("palette.none", { q: "x" }), " | ", rich("panel.join.j3")]);
  };
  it("defaults to English outside a provider", () => {
    const out = renderToStaticMarkup(createElement(Probe));
    expect(out).toContain('data-lang="en"');
    expect(out).toContain('dir="ltr"');
    expect(out).toContain("Wallet");
    expect(out).toContain("Nothing matches “x”.");
    expect(out).toMatch(/<b[^>]*>Done<\/b>/);
  });
  it("gives Arabic text, rtl and bold-marked rich text inside an Arabic provider", () => {
    const out = renderToStaticMarkup(createElement(I18nProvider, { lang: "ar", children: createElement(Probe) }));
    expect(out).toContain('data-lang="ar"');
    expect(out).toContain('dir="rtl"');
    expect(out).toContain("المحفظة");
    expect(out).toContain("لا توجد نتائج لـ «x»");
    expect(out).toMatch(/<b[^>]*>Done<\/b>/);
    expect(out).not.toContain("**");
  });
  it("components render through it: status badge, semantic badge and the sign-out button", () => {
    const ar = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(I18nProvider, { lang: "ar", children: el }));
    expect(ar(createElement(StatusBadge, { status: "RUNNING" }))).toContain("يعمل");
    expect(renderToStaticMarkup(createElement(StatusBadge, { status: "RUNNING" }))).toContain("Running");
    expect(ar(createElement(SemanticBadge, { kind: "OWNER" }))).toContain("المالك");
    expect(renderToStaticMarkup(createElement(SemanticBadge, { kind: "OWNER" }))).toContain(">OWNER<");
    const out = renderToStaticMarkup(createElement(SignOutButton, { lang: "ar", variant: "row" }));
    expect(out).toContain('aria-label="تسجيل الخروج"');
    expect(renderToStaticMarkup(createElement(SignOutButton))).toContain('aria-label="Sign out"');
  });
});

describe("Arabic dashboard: helpers", () => {
  it("dates and relative times speak Arabic on request and stay English by default", () => {
    const d = "2026-03-05T10:00:00Z";
    expect(dateTime(d)).toContain("Mar");
    expect(dateTime(d, "ar")).toContain("مارس");
    expect(shortDate(d, "ar")).toContain("مارس");
    expect(timeAgo(new Date(Date.now() - 5 * 60_000), "ar")).toMatch(/^منذ 5 د$/);
    expect(timeAgo(new Date(Date.now() - 5 * 60_000))).toBe("5m ago");
  });
  it("breadcrumb labels translate, ids and unknown names pass through", () => {
    const t = (k: string) => translate("ar", k);
    const c = buildCrumbs("/dashboard/wallet");
    expect(c.map((x) => localizeCrumbLabel(x, t))).toEqual(["لوحة التحكم", "المحفظة"]);
    expect(buildCrumbs("/dashboard/servers/abc", { abc: "x" }, "backups").map((x) => localizeCrumbLabel(x, t)).at(-1)).toBe("النسخ الاحتياطية");
    // a customer's own server called "Wallet" is a name, not a built-in label
    const named = buildCrumbs("/dashboard/servers/abc", { abc: "Wallet" }, "files");
    expect(named.map((x) => localizeCrumbLabel(x, t))).toContain("Wallet");
  });
  it("known server messages are shown in Arabic; unknown text and English pass through", () => {
    expect(localizeMessage("ar", "Insufficient balance, add funds from the Wallet page.")).toMatch(ARABIC);
    expect(localizeMessage("ar", "Server not found")).toMatch(ARABIC);
    expect(localizeMessage("ar", "DNS automation off, players use IP:port")).toMatch(ARABIC);
    expect(localizeMessage("ar", "Deleted 3 item(s)")).toBe("تم حذف 3 عنصر");
    expect(localizeMessage("ar", "Renewed for 30 days")).toMatch(ARABIC);
    expect(localizeMessage("ar", "Some brand new message")).toBe("Some brand new message");
    expect(localizeMessage("en", "Server not found")).toBe("Server not found");
  });
});

describe("Arabic dashboard: legal pages", () => {
  const render = (page: "terms" | "privacy" | "refunds", lang: "en" | "ar") =>
    renderToStaticMarkup(createElement(LegalBody, { page, lang, name: "DriftPVP", currency: "QAR", min: "10 QAR", discordUrl: "https://discord.gg/x" }));
  const text = (h: string) => h.replace(/<[^>]+>/g, " ");
  it("renders terms, privacy and refunds in Arabic with the translation note and the links", () => {
    for (const [page, title] of [["terms", "شروط الخدمة"], ["privacy", "سياسة الخصوصية"], ["refunds", "سياسة الاسترداد"]] as const) {
      const out = render(page, "ar");
      expect(out).toContain(title);
      expect(out).toContain('data-testid="legal-ar-note"');
      expect(out).toContain("آخر تحديث");
      expect(text(out)).not.toMatch(/\{\w+\}/);
      expect(text(out)).not.toContain("**");
      // every section heading is Arabic apart from numbers
      for (const s of LEGAL_PAGES[page].sections) expect(out).toContain(DICT[s.title].ar);
    }
    expect(render("terms", "ar")).toContain('href="/refunds"');
    expect(render("terms", "ar")).toContain('href="https://discord.gg/x"');
    expect(render("refunds", "ar")).toContain("10 QAR");
    for (const k of LEGAL_PROOF_KEYS) expect(render("refunds", "ar")).toContain(DICT[k].ar);
  });
  it("English output is unchanged and carries no Arabic note", () => {
    const out = render("terms", "en");
    expect(out).toContain("Terms of Service");
    expect(out).toContain("Last updated 15 December 2026");
    expect(out).toContain("DriftPVP, a Minecraft server hosting service run from Qatar");
    expect(out).toContain('href="/refunds"');
    expect(out).not.toContain("legal-ar-note");
    expect(render("privacy", "en")).toMatch(/<b[^>]*>Account:<\/b> your name, email address/);
  });
  it("the three page files only delegate to LegalBody with the visitor's language", () => {
    for (const p of ["terms", "privacy", "refunds"]) {
      const src = read(`src/app/(store)/${p}/page.tsx`);
      expect(src).toContain("<LegalBody");
      expect(src).toContain("getLocale()");
      expect(src).toContain(`legal.${p}.title`);
    }
  });
});

describe("Arabic dashboard: no raw English left for key UI strings in the converted files", () => {
  const pins: Record<string, string[]> = {
    "src/components/dashboard/dashboard-board.tsx": [">Your servers<", ">Recent transactions<", '"Resource summary"', ">New group<", "Drop servers here", "title=\"Quick console\""],
    "src/components/dashboard/server-card.tsx": [">Plan limits<", "Open panel", ">External<", "Address copied"],
    "src/components/dashboard/notices.tsx": ["Mark all read", ">Notifications<", "Browser notifications"],
    "src/components/wallet/transfer-card.tsx": ["Send to another account", "Recipient email", "Saved recipients"],
    "src/components/wallet/referral-card.tsx": ["Refer friends, earn credit", ">Signed up<"],
    "src/app/dashboard/(main)/wallet/page.tsx": [">Transaction ledger<", "Account balance", "Payment methods", "Total spent"],
    "src/components/account-forms.tsx": [">Profile<", "Save profile", "Update password"],
    "src/components/account-security.tsx": ["Two-factor authentication</h2>", "Set up 2FA", "Where you&apos;re signed in"],
    "src/app/dashboard/receipts/[txId]/page.tsx": ["Billed to", "Total paid from wallet", "Back to wallet"],
    "src/components/panel/header.tsx": ["Force stop</button>", "> Start\n", "More server actions", "Open server menu"],
    "src/components/panel/left-rail.tsx": ["Search server page", "Server control", "Switch server"],
    "src/components/panel/console-pro.tsx": ["Diagnose log", "Search console output…", "Jump to latest", "LIVE CONSOLE"],
    "src/components/server/file-manager.tsx": [">Upload</button>", "This folder is empty", ">Actions</th>", ">Modified</th>"],
    "src/components/server/backups-panel.tsx": [">Backup slots<", "Create backup</button>", "Restore Server<"],
    "src/components/server/properties-editor.tsx": ['"Raw file"', "Open MOTD Studio", "Changes are written to server.properties"],
    "src/components/panel/plugins.tsx": [">Updates<", "Check for updates", "Find &amp; install"],
    "src/components/server/billing-panel.tsx": [">Monthly price<", "Auto-renew from wallet balance", ">General<"],
    "src/components/panel/grace-banner.tsx": ["Renew now", "Download world (.zip)"],
    "src/components/panel/how-to-join.tsx": ["Your server address", "Phone and console friends?"],
    "src/components/global-chrome.tsx": ["Search pages, servers, tickets…", "Keyboard shortcuts"],
  };
  for (const [file, snippets] of Object.entries(pins)) {
    it(`${file} takes its text from the dictionary`, () => {
      const src = read(file);
      for (const s of snippets) expect(src, `${file} still contains ${JSON.stringify(s)}`).not.toContain(s);
      expect(src).toMatch(/useT\(\)|from "@\/lib\/i18n"/);
    });
  }
  it("the panel sources use logical properties for direction, not left / right", () => {
    for (const f of ["src/components/panel/server-panel.tsx", "src/components/panel/left-rail.tsx", "src/components/panel/header.tsx", "src/components/dashboard/server-card.tsx", "src/components/wallet/transfer-card.tsx"]) {
      expect(read(f), f).not.toMatch(/\b(?:ml|mr|pl|pr)-\d|\btext-(?:left|right)\b|\b(?:left|right)-\d/);
    }
  });
});

describe("Arabic dashboard: dialogs keep the language of the page they open over", () => {
  it("Modal and Drawer always set dir and lang explicitly, including ltr / en", () => {
    const src = read("src/components/ui/primitives.tsx");
    expect(src).toContain("dir={dir ?? i18n.dir} lang={lang ?? i18n.lang}");
    expect(src).toContain("dir={dir} lang={uiLang}");
    expect(src).not.toContain('i18n.lang === "ar" ? "rtl" : undefined');
  });
  it("pageLang follows the closest [data-lang] around the focused element, then the first wrapper, then <html>", () => {
    type N = { getAttribute(n: string): string | null; closest(sel: string): N | null };
    const node = (attrs: Record<string, string>, parent?: N): N => {
      const self: N = { getAttribute: (n) => attrs[n] ?? null, closest: () => ("data-lang" in attrs ? self : (parent?.closest("[data-lang]") ?? null)) };
      return self;
    };
    const panel = node({ "data-lang": "ar" });
    const island = node({ "data-lang": "en" }, panel);
    const inIsland = node({}, island);
    const inPanel = node({}, panel);
    const html = (lang: string) => node({ lang });
    const doc = (active: N | null, first: N | null, root = html("ar")) => ({ activeElement: active, querySelector: () => first, documentElement: root });
    expect(pageLang(doc(inIsland, panel))).toBe("en"); // a tool inside an English island on an Arabic page
    expect(pageLang(doc(inPanel, panel))).toBe("ar");
    expect(pageLang(doc(null, panel))).toBe("ar"); // nothing focused: first wrapper
    expect(pageLang(doc(node({}), island))).toBe("en");
    expect(pageLang(doc(null, null, html("ar")))).toBe("ar");
    expect(pageLang(doc(null, null, html("en")))).toBe("en");
  });
  it("resolveUiLang: a pinned language wins over the document, otherwise the document decides", () => {
    const el = (lang: string) => ({ getAttribute: (n: string) => (n === "data-lang" ? lang : null), closest: () => null });
    const arDoc = { activeElement: null, querySelector: () => el("ar"), documentElement: el("ar") };
    const enDoc = { activeElement: null, querySelector: () => el("en"), documentElement: el("en") };
    expect(resolveUiLang("en", arDoc)).toBe("en");
    expect(resolveUiLang("ar", enDoc)).toBe("ar");
    expect(resolveUiLang(undefined, arDoc)).toBe("ar");
    expect(resolveUiLang(undefined, enDoc)).toBe("en");
    for (const f of ["src/components/ui/confirm-dialog.tsx", "src/components/ui/toast.tsx"]) expect(read(f), f).toContain("resolveUiLang(forced)");
    expect(read("src/components/ui/confirm-dialog.tsx").match(/\}, \[forced\]\)/g)?.length).toBe(2);
  });
  it("toastPresentation maps a language to direction, dismiss label and localized text", () => {
    expect(toastPresentation("ar", "Server not found")).toEqual({ dir: "rtl", dismissLabel: DICT["toast.dismiss"].ar, text: DICT["err.serverNotFound"].ar });
    expect(toastPresentation("en", "Server not found")).toEqual({ dir: "ltr", dismissLabel: "Dismiss notification", text: "Server not found" });
  });
  it("a nested toast provider forwards to the outer stack in its language and renders no second stack", () => {
    const outer = vi.fn();
    forwardToast(outer, "en")("error", "Server not found");
    expect(outer).toHaveBeenCalledWith("error", "Server not found", undefined, "en");
    const out = renderToStaticMarkup(createElement(I18nProvider, { lang: "ar", children: createElement(ToastProvider, { children: createElement(EnglishOnly, { children: "x" }) }) }));
    expect(out.match(/aria-live="polite"/g)?.length).toBe(1);
  });
  it("useToast outside a provider returns the same function every time", () => {
    const seen: unknown[] = [];
    const Probe = () => { seen.push(useToast()); seen.push(useToast()); return null; };
    renderToStaticMarkup(createElement(Probe));
    renderToStaticMarkup(createElement(Probe));
    expect(new Set(seen).size).toBe(1);
  });
  it("EnglishOnly brings its own English toast and confirm providers", () => {
    const src = read("src/components/english-only.tsx");
    expect(src).toContain('<ToastProvider lang="en">');
    expect(src).toContain('<ConfirmProvider lang="en">');
    const out = renderToStaticMarkup(createElement(I18nProvider, { lang: "ar", children: createElement(EnglishOnly, { children: "x" }) }));
    expect(out).toContain('data-english-only=""');
  });
  it("the add-on preview overlay carries its own dir and lang and is translated", () => {
    const src = read("src/components/panel/addon-cards.tsx");
    expect(src).toContain("dir={dir} lang={lang} data-lang={lang}");
    for (const k of ["panel.addons.closePreview", "panel.addons.noDesc", "panel.addons.downloads", "panel.addons.updatedOn"]) expect(src).toContain(k);
    expect(src).not.toContain("No description provided.");
  });
  it("horizontal move buttons flip their chevrons in RTL and name the real direction", () => {
    expect(read("src/components/dnd.tsx")).toContain('!vertical && "rtl:rotate-180"');
    expect(DICT["dnd.left"].ar).toContain("لليمين");
    expect(DICT["dnd.right"].ar).toContain("لليسار");
  });
});

describe("Arabic dashboard: untranslated areas are explicit and read as English", () => {
  it("every English-only panel tool is wrapped in <EnglishOnly> and every wrapped tool is in the list", () => {
    const src = read("src/components/panel/server-panel.tsx");
    for (const id of ENGLISH_ONLY_PANEL_TOOLS) expect(src, id).toMatch(new RegExp(`tool === "${id}"[\\s\\S]{0,260}?<EnglishOnly`));
    // reverse: a wrapper without a list entry (the wrapper sits within 260 characters after its `tool === "id"` check)
    const wrapped = [...src.matchAll(/tool === "(\w+)"[\s\S]{0,260}?<EnglishOnly/g)].map((m) => m[1]);
    expect(wrapped.filter((id) => !ENGLISH_ONLY_PANEL_TOOLS.includes(id))).toEqual([]);
    expect(new Set(ENGLISH_ONLY_PANEL_TOOLS).size).toBe(ENGLISH_ONLY_PANEL_TOOLS.length);
    for (const id of ENGLISH_ONLY_PANEL_TOOLS) expect(TOOL_IDS as readonly string[], id).toContain(id);
  });
  it("<EnglishOnly> is used only in the files listed in ENGLISH_ONLY_SECTIONS", () => {
    const walk = (d: string): string[] => readdirSync(join(process.cwd(), d)).flatMap((n) => { const p = `${d}/${n}`; return statSync(join(process.cwd(), p)).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : []; });
    const users = walk("src").filter((f) => f !== "src/components/english-only.tsx" && /<EnglishOnly[\s>]/.test(read(f)));
    expect(users.sort()).toEqual(ENGLISH_ONLY_SECTIONS.map((s) => s.file).sort());
  });
  it("every server-panel tool is translated: the panel tools have no leftover English-only gate", () => {
    expect(ENGLISH_ONLY_PANEL_TOOLS).toEqual([]);
    for (const f of ["src/components/panel/server-panel.tsx", "src/components/server/billing-panel.tsx", "src/components/server/properties-editor.tsx"]) expect(read(f), f).not.toContain("<EnglishOnly");
  });
  it("EnglishOnly renders ltr / en with an English provider inside an Arabic one", () => {
    const Probe = () => createElement("span", null, useT().t("nav.wallet"));
    const el = createElement(I18nProvider, { lang: "ar", children: createElement(EnglishOnly, { children: createElement(Probe) }) });
    const out = renderToStaticMarkup(el);
    expect(out).toContain('dir="ltr" lang="en" data-lang="en"');
    expect(out).toContain(">Wallet<");
  });
});

describe("Arabic dashboard: exact English kept, plurals and dates", () => {
  it("restores the original English strings", () => {
    expect(DICT["panel.con.tpsHint"].en).toBe("Ticks per second, 20 is perfect, below 15 players feel lag");
    expect(DICT["panel.addons.uploadedPlugin"].en).toBe("Uploaded, restart to load the plugin(s)");
    expect(DICT["panel.addons.uploadedMod"].en).toBe("Uploaded, restart to load the mod(s)");
    expect(DICT["panel.grace.chip"].en).toBe("Grace");
    expect(DICT["dash.del.title"].en).toBe(DELETION_REQUEST_TITLE);
    expect(DICT["legal.date"].en).toBe(POLICY_UPDATED);
  });
  it("the new English strings follow the casing guard (no Add Funds, Top-Up or Top Up)", () => {
    for (const [k, e] of Object.entries(NEW)) expect(e.en, k).not.toMatch(/Add Funds|Top-Up|Top Up/);
  });
  it("Arabic plural forms: 1, 2, 3-10, 11+ (and 0)", () => {
    expect([1, 2, 3, 10, 11, 25, 100, 102, 0].map((n) => pluralCategory("ar", n))).toEqual(["one", "two", "few", "few", "many", "many", "many", "many", "many"]);
    expect(pluralCategory("en", 1)).toBe("one");
    expect(pluralCategory("en", 5)).toBe("many");
    expect(translate("ar", pluralKey("ar", "dash.trial.days", 1), { n: 1 })).toContain("يوم واحد");
    expect(translate("ar", pluralKey("ar", "dash.trial.days", 2), { n: 2 })).toContain("يومان");
    expect(translate("ar", pluralKey("ar", "dash.trial.days", 5), { n: 5 })).toContain("5 أيام");
    expect(translate("ar", pluralKey("ar", "dash.trial.days", 15), { n: 15 })).toContain("15 يوماً");
    expect(translate("en", pluralKey("en", "dash.trial.days", 1), { n: 1 })).toBe("Free Trial: 1 day left");
    expect(translate("en", pluralKey("en", "dash.del.servers", 3), { n: 3 })).toBe("3 active servers");
    expect(translate("ar", pluralKey("ar", "panel.bill.daysLeft", 12), { n: 12 })).toBe("متبقٍ 12 يوماً");
  });
  it("the trial badge text and the translated badge share one source of truth", () => {
    const end = new Date(Date.now() + 5 * 86_400_000).toISOString();
    expect(trialBadgeParts(end)).toEqual({ kind: "days", n: 5 });
    expect(trialBadgeText(end)).toBe(translate("en", pluralKey("en", "dash.trial.days", 5), { n: 5 }));
    expect(trialBadgeText(null)).toBe(translate("en", "dash.trial.badge"));
    expect(trialBadgeText(new Date(Date.now() - 1000).toISOString())).toBe(translate("en", "dash.trial.ended"));
    expect(read("src/components/dashboard/trial-keep.tsx")).toContain("trialBadgeParts");
  });
  it("plan lines keep their English and speak Arabic on request", () => {
    const input = { ramGb: 4, cpuCores: 2, storageGb: 40, maxPlayers: null, backupSlots: 3, databases: 1 };
    const en = planLines(input, 1);
    expect(en[1].hint).toBe("A vCPU is one slice of the processor. You can use up to 200% in total.");
    expect(en[3].value).toBe("Not limited");
    expect(en[5].value).toBe("1 database");
    const ar = planLines(input, 1, "ar");
    for (const l of ar) expect(l.label + l.hint).toMatch(ARABIC);
  });
  it("the default backup name uses a neutral numeric date", () => {
    const src = read("src/components/server/backups-panel.tsx");
    expect(src).toContain("toISOString().slice(0, 10)");
    expect(src).not.toContain("en-GB");
  });
});

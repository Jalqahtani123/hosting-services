import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RootI18n } from "@/components/root-i18n";
import { useT } from "@/components/i18n-provider";
import { applyHtmlLangDir, isAdminPath, PATHNAME_HEADER, resolveHtmlLangDir, withRequestHeader } from "@/lib/html-lang";

const mockPath = vi.hoisted(() => ({ value: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => mockPath.value }));

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("resolveHtmlLangDir", () => {
  it("admin paths are always English and left-to-right, even with the Arabic cookie", () => {
    for (const p of ["/admin", "/admin/", "/admin/network", "/admin/users/abc/view"]) {
      expect(resolveHtmlLangDir(p, "ar"), p).toEqual({ lang: "en", dir: "ltr" });
      expect(resolveHtmlLangDir(p, "en"), p).toEqual({ lang: "en", dir: "ltr" });
    }
  });
  it("look-alike prefixes are not admin", () => {
    expect(isAdminPath("/administrator")).toBe(false);
    expect(isAdminPath("/adminx/y")).toBe(false);
    expect(resolveHtmlLangDir("/administrator", "ar")).toEqual({ lang: "ar", dir: "rtl" });
  });
  it("case and encoding variants are not admin (the router matches /admin case-sensitively and decoded paths are not rewritten)", () => {
    expect(isAdminPath("/ADMIN")).toBe(false);
    expect(isAdminPath("/%61dmin")).toBe(false);
    expect(isAdminPath("/admin%2Fx")).toBe(false);
    expect(isAdminPath("/admin/")).toBe(true);
  });
  it("follows the sequence /admin -> /dashboard -> /admin on soft navigation", () => {
    const seq = ["/admin", "/dashboard", "/admin"].map((p) => resolveHtmlLangDir(p, "ar"));
    expect(seq).toEqual([{ lang: "en", dir: "ltr" }, { lang: "ar", dir: "rtl" }, { lang: "en", dir: "ltr" }]);
  });
  it("every other route follows the cookie", () => {
    for (const p of ["/", "/login", "/dashboard", "/dashboard/servers/1", null, undefined]) {
      expect(resolveHtmlLangDir(p, "ar"), String(p)).toEqual({ lang: "ar", dir: "rtl" });
      expect(resolveHtmlLangDir(p, "en"), String(p)).toEqual({ lang: "en", dir: "ltr" });
    }
  });
});

describe("withRequestHeader", () => {
  const next = () => new Response(null, { headers: { "x-middleware-next": "1" } });
  it("forwards the header and keeps the incoming ones on a pass-through", () => {
    const res = withRequestHeader(next(), new Headers({ cookie: "lang=ar", host: "x" }), PATHNAME_HEADER, "/admin");
    expect(res.headers.get(`x-middleware-request-${PATHNAME_HEADER}`)).toBe("/admin");
    expect(res.headers.get("x-middleware-request-cookie")).toBe("lang=ar");
    expect(res.headers.get("x-middleware-override-headers")?.split(",")).toEqual(expect.arrayContaining(["cookie", "host", PATHNAME_HEADER]));
  });
  it("appends to an existing override list instead of clobbering it", () => {
    const base = new Response(null, { headers: { "x-middleware-next": "1", "x-middleware-override-headers": "x-keep", "x-middleware-request-x-keep": "1" } });
    const res = withRequestHeader(base, new Headers(), PATHNAME_HEADER, "/admin");
    expect(res.headers.get("x-middleware-override-headers")?.split(",")).toEqual(expect.arrayContaining(["x-keep", PATHNAME_HEADER]));
    expect(res.headers.get("x-middleware-request-x-keep")).toBe("1");
  });
  it("overwrites a client-sent x-pathname", () => {
    const res = withRequestHeader(next(), new Headers({ [PATHNAME_HEADER]: "/spoofed" }), PATHNAME_HEADER, "/dashboard");
    expect(res.headers.get(`x-middleware-request-${PATHNAME_HEADER}`)).toBe("/dashboard");
  });
  it("does not override a request header the response already set", () => {
    const base = new Response(null, { headers: { "x-middleware-next": "1", "x-middleware-request-cookie": "set-by-auth" } });
    const res = withRequestHeader(base, new Headers({ cookie: "lang=ar" }), PATHNAME_HEADER, "/admin");
    expect(res.headers.get("x-middleware-request-cookie")).toBe("set-by-auth");
  });
  it("leaves redirects untouched", () => {
    const redirect = new Response(null, { status: 307, headers: { location: "/login" } });
    const res = withRequestHeader(redirect, new Headers(), PATHNAME_HEADER, "/admin");
    expect(res.headers.get("x-middleware-override-headers")).toBeNull();
  });
});

describe("RootI18n", () => {
  const Probe = () => {
    const { lang, dir, t } = useT();
    return createElement("p", { "data-lang": lang, dir }, t("nav.wallet"));
  };
  const render = (path: string, cookieLang: "ar" | "en") => {
    mockPath.value = path;
    return renderToStaticMarkup(createElement(RootI18n, { cookieLang, children: createElement(Probe) }));
  };
  it("is English and left-to-right on admin with the Arabic cookie, Arabic elsewhere", () => {
    expect(render("/admin/network", "ar")).toContain('data-lang="en" dir="ltr"');
    expect(render("/dashboard", "ar")).toContain('data-lang="ar" dir="rtl"');
    expect(render("/admin", "ar")).toContain('data-lang="en" dir="ltr"');
  });
  it("follows the cookie on non-admin routes in English too", () => {
    expect(render("/", "en")).toContain('data-lang="en" dir="ltr"');
  });
  it("syncs <html> across /admin -> /dashboard -> /admin with the Arabic cookie, writing only on change", () => {
    const html = { lang: "ar", dir: "rtl" };
    const seen = ["/admin", "/dashboard", "/admin"].map((p) => {
      const { lang, dir } = resolveHtmlLangDir(p, "ar");
      const changed = applyHtmlLangDir(html, lang, dir);
      return { ...html, changed };
    });
    expect(seen).toEqual([
      { lang: "en", dir: "ltr", changed: true },
      { lang: "ar", dir: "rtl", changed: true },
      { lang: "en", dir: "ltr", changed: true },
    ]);
    expect(applyHtmlLangDir(html, "en", "ltr")).toBe(false);
  });
  it("applyHtmlLangDir does not write when values are equal", () => {
    const writes: string[] = [];
    const el = {
      _l: "en", _d: "ltr",
      get lang() { return this._l; }, set lang(v: string) { writes.push("lang"); this._l = v; },
      get dir() { return this._d; }, set dir(v: string) { writes.push("dir"); this._d = v; },
    };
    expect(applyHtmlLangDir(el, "en", "ltr")).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe("wiring", () => {
  it("the root layout derives <html> and the root provider from the helper", () => {
    const src = read("src/app/layout.tsx");
    expect(src).toContain("resolveHtmlLangDir(h.get(PATHNAME_HEADER), cookieLang)");
    expect(src).toContain("<html lang={lang} dir={dir}");
    expect(src).toContain("<RootI18n cookieLang={cookieLang}>");
  });
  it("the middleware sets the pathname header and keeps its gating", () => {
    const src = read("src/middleware.ts");
    expect(src).toContain("withRequestHeader(res ?? NextResponse.next(), req.headers, PATHNAME_HEADER, req.nextUrl.pathname)");
    expect(src).toContain('const GATED = ["/dashboard", "/admin"');
  });
  it("admin layout still forces English, so the command palette in admin has English labels", () => {
    const admin = read("src/app/admin/layout.tsx");
    expect(admin).toContain('<I18nProvider lang="en">');
    expect(admin).toContain('lang="en"');
    // the palette reads its language from useT(), which resolves to the nearest provider (the admin one)
    expect(read("src/components/global-chrome.tsx")).toContain("const { t, lang } = useT();");
  });
});

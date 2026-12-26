import type { Lang } from "./i18n-dict";

/** Request header the middleware sets on every matched request so server layouts can see the pathname. */
export const PATHNAME_HEADER = "x-pathname";

/** True for /admin and anything below it, never for look-alikes such as /administrator. */
export function isAdminPath(pathname: string | null | undefined): boolean {
  return pathname === "/admin" || (pathname?.startsWith("/admin/") ?? false);
}

/** <html> language and direction: admin is always English, left-to-right; every other route follows the cookie language. */
export function resolveHtmlLangDir(pathname: string | null | undefined, cookieLang: Lang): { lang: Lang; dir: "ltr" | "rtl" } {
  const lang: Lang = isAdminPath(pathname) ? "en" : cookieLang;
  return { lang, dir: lang === "ar" ? "rtl" : "ltr" };
}

/** Mirrors lang/dir onto an element (<html>), writing only what differs. Returns whether anything changed. */
export function applyHtmlLangDir(el: { lang: string; dir: string }, lang: string, dir: string): boolean {
  let changed = false;
  if (el.lang !== lang) {
    el.lang = lang;
    changed = true;
  }
  if (el.dir !== dir) {
    el.dir = dir;
    changed = true;
  }
  return changed;
}

/**
 * Adds a request header to a NextResponse.next() the way `NextResponse.next({ request: { headers } })` does
 * (the auth wrapper builds its own pass-through response, so the header is attached afterwards). Redirects are left alone.
 */
export function withRequestHeader(res: Response, incoming: Headers, name: string, value: string): Response {
  if (res.headers.get("x-middleware-next") !== "1") return res;
  const names = new Set<string>(res.headers.get("x-middleware-override-headers")?.split(",").filter(Boolean) ?? []);
  incoming.forEach((_v, k) => names.add(k));
  names.add(name);
  res.headers.set("x-middleware-override-headers", [...names].join(","));
  res.headers.set(`x-middleware-request-${name}`, value);
  incoming.forEach((v, k) => {
    const key = `x-middleware-request-${k}`;
    if (k !== name && !res.headers.has(key)) res.headers.set(key, v);
  });
  return res;
}

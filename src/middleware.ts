import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import authConfig from "./auth.config";
import { getRequestOrigin } from "./lib/origin";
import { PATHNAME_HEADER, withRequestHeader } from "./lib/html-lang";
import { applySecurityHeaders, requestIsHttps } from "./lib/security-headers";

const { auth } = NextAuth(authConfig);

const ADMIN_ONLY = ["/admin/appearance", "/admin/plans", "/admin/presets", "/admin/operations", "/admin/audit", "/admin/topups"];

type MiddlewareFn = (req: NextRequest, event: NextFetchEvent) => Promise<Response | undefined> | Response | undefined;

const authGate = auth((req) => {
  const { pathname, search } = req.nextUrl;
  // Redirect on the host the browser used (tunnel domain / LAN IP:port), never Next's internal localhost:3000.
  const at = (path: string) => new URL(path, getRequestOrigin(req.headers) || req.nextUrl.origin);
  const user = req.auth?.user;
  const isAuthPage = ["/login", "/register", "/forgot-password", "/reset-password"].some((p) => pathname.startsWith(p));

  const isVerify = pathname.startsWith("/verify-2fa");
  if (user?.mfaPending) {
    // Signed in with a password/OAuth but the authenticator code is still missing.
    if (isVerify) return NextResponse.next();
    const url = at("/verify-2fa");
    if (!isAuthPage) url.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(url);
  }
  if (isVerify) return NextResponse.redirect(at(user ? "/dashboard" : "/login"));

  if (isAuthPage) {
    if (user) return NextResponse.redirect(at("/dashboard"));
    return NextResponse.next();
  }

  if (!user) {
    const url = at("/login");
    url.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(url);
  }

  if (pathname.startsWith("/admin")) {
    const role = user.role;
    if (role !== "ADMIN" && role !== "STAFF") return NextResponse.redirect(at("/dashboard"));
    if (role !== "ADMIN" && ADMIN_ONLY.some((p) => pathname.startsWith(p))) {
      return NextResponse.redirect(at("/admin"));
    }
  }
  return NextResponse.next();
});

// Paths that need the session check; everything else only gets the security headers.
const GATED = ["/dashboard", "/admin", "/login", "/register", "/forgot-password", "/reset-password", "/verify-2fa"];

export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  const gated = GATED.some((p) => req.nextUrl.pathname === p || req.nextUrl.pathname.startsWith(`${p}/`));
  const res = gated ? await (authGate as unknown as MiddlewareFn)(req, event) : NextResponse.next();
  // One place for every return path (next, redirects) of the auth gate and of public pages/API routes.
  // The root layout needs the pathname to pick <html lang dir> (admin is always English, left-to-right).
  const withPath = withRequestHeader(res ?? NextResponse.next(), req.headers, PATHNAME_HEADER, req.nextUrl.pathname);
  return applySecurityHeaders(withPath, requestIsHttps(req.headers, req.nextUrl));
}

// The gated prefixes (explicit entries, so dotted ids like /admin/users/a.b/view stay gated) plus every page and API
// route for the headers. The last entry skips Next's static assets and file-extension paths (public/ files, sw.js,
// manifest, images): those get no extra headers and no middleware cost. Gating is decided in the wrapper by prefix.
export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/login", "/register", "/forgot-password", "/reset-password", "/verify-2fa", "/((?!_next/static|_next/image|.*\\..*).*)"],
};

import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import authConfig from "./auth.config";
import { getRequestOrigin } from "./lib/origin";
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
  const gated = GATED.some((p) => req.nextUrl.pathname.startsWith(p));
  const res = gated ? await (authGate as unknown as MiddlewareFn)(req, event) : NextResponse.next();
  // One place for every return path (next, redirects) of the auth gate and of public pages/API routes.
  return applySecurityHeaders(res ?? NextResponse.next(), requestIsHttps(req.headers, req.nextUrl));
}

// Pages and API routes (incl. webhooks). Skips Next's static assets and any path with a file extension
// (public/ files, sw.js, manifest, images): those get no extra headers and no middleware cost.
export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)"],
};

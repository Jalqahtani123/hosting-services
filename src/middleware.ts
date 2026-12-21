import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "./auth.config";
import { getRequestOrigin } from "./lib/origin";

const { auth } = NextAuth(authConfig);

const ADMIN_ONLY = ["/admin/appearance", "/admin/plans", "/admin/presets", "/admin/operations", "/admin/audit", "/admin/topups"];

export default auth((req) => {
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

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/login", "/register", "/forgot-password", "/reset-password", "/verify-2fa"],
};

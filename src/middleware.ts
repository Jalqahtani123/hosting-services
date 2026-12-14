import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "./auth.config";

const { auth } = NextAuth(authConfig);

const ADMIN_ONLY = ["/admin/appearance", "/admin/plans", "/admin/presets", "/admin/operations", "/admin/audit"];

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const user = req.auth?.user;
  const isAuthPage = ["/login", "/register", "/forgot-password", "/reset-password"].some((p) => pathname.startsWith(p));

  if (isAuthPage) {
    if (user) return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
    return NextResponse.next();
  }

  if (!user) {
    const url = new URL("/login", req.nextUrl);
    url.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(url);
  }

  if (pathname.startsWith("/admin")) {
    const role = user.role;
    if (role !== "ADMIN" && role !== "STAFF") return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
    if (role !== "ADMIN" && ADMIN_ONLY.some((p) => pathname.startsWith(p))) {
      return NextResponse.redirect(new URL("/admin", req.nextUrl));
    }
  }
  return NextResponse.next();
});

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/login", "/register", "/forgot-password", "/reset-password"],
};

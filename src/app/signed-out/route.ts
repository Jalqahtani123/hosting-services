import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { getSessionUser, SESSION_COOKIE } from "@/lib/session";
import { absoluteUrl } from "@/lib/origin";

export const dynamic = "force-dynamic";

/** Clears a session cookie that is still signed but no longer valid (revoked elsewhere / account suspended). */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (session?.user?.id && !session.user.mfaPending && (await getSessionUser())) return NextResponse.redirect(absoluteUrl("/dashboard", req.headers));
  const stale = req.cookies.getAll().filter((c) => SESSION_COOKIE.test(c.name));
  const res = NextResponse.redirect(absoluteUrl(session?.user || stale.length ? "/login?error=revoked" : "/login", req.headers));
  // Expire every Auth.js session cookie (plain, __Secure- and chunked .0/.1 variants) on this host.
  for (const c of stale) {
    res.cookies.set(c.name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: c.name.startsWith("__Secure-") });
  }
  return res;
}

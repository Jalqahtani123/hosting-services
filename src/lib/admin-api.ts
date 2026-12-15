import "server-only";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";

/** Route-handler guard: returns the ADMIN user or a 401/403 JSON response (never redirects). */
export async function adminOr403() {
  const user = await getSessionUser();
  if (!user) return { user: null, denied: NextResponse.json({ error: "Sign in required" }, { status: 401 }) } as const;
  if (user.role !== "ADMIN" || user.isActive === false) return { user: null, denied: NextResponse.json({ error: "Forbidden" }, { status: 403 }) } as const;
  return { user, denied: null } as const;
}

import "server-only";
import { redirect } from "next/navigation";
import type { Role, User } from "@prisma/client";
import { auth } from "@/auth";
import { prisma } from "./prisma";
import { cookies } from "next/headers";
import { sessionRevoked } from "./user-sessions";

export const SESSION_COOKIE = /(^|[.-])(authjs|next-auth)\.session-token(\.\d+)?$/;

async function hasSessionCookie(): Promise<boolean> {
  try {
    return (await cookies()).getAll().some((c) => SESSION_COOKIE.test(c.name));
  } catch {
    return false;
  }
}

/** Loads the signed-in user from the database (the source of truth for role & status). */
export async function getSessionUser(): Promise<User | null> {
  const session = await auth();
  if (!session?.user?.id || session.user.mfaPending) return null;
  if (await sessionRevoked(session.user.sid)) return null;
  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user || user.status === "SUSPENDED" || !user.isActive) return null;
  return user;
}

export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) {
    const session = await auth();
    if (session?.user?.mfaPending) redirect("/verify-2fa");
    // A session cookie that is no longer usable (revoked, suspended, expired re-check) must be cleared by
    // /signed-out — otherwise middleware still sees it and bounces /login back here forever.
    redirect(session?.user?.id || (await hasSessionCookie()) ? "/signed-out" : "/login");
  }
  return user;
}

export async function requireRole(...roles: Role[]): Promise<User> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect(user.role === "USER" ? "/dashboard" : "/admin");
  return user;
}

export const requireStaff = () => requireRole("STAFF", "ADMIN");
export const requireAdmin = () => requireRole("ADMIN");

export function isStaff(user: Pick<User, "role"> | null | undefined): boolean {
  return user?.role === "STAFF" || user?.role === "ADMIN";
}

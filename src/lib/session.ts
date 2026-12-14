import "server-only";
import { redirect } from "next/navigation";
import type { Role, User } from "@prisma/client";
import { auth } from "@/auth";
import { prisma } from "./prisma";

/** Loads the signed-in user from the database (the source of truth for role & status). */
export async function getSessionUser(): Promise<User | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user || user.status === "SUSPENDED") return null;
  return user;
}

export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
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

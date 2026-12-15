import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "./prisma";
import { getSessionUser } from "./session";
import { ForbiddenError, permissionsFor, type PermissionKey, type StaffPermissionSet } from "./rbac-types";

export * from "./rbac-types";

/** ADMIN → everything; STAFF → granted flags (missing = false); USER / inactive → nothing. */
export function getEffectivePermissions(user: Pick<User, "role" | "staffPermissions" | "isActive"> | null | undefined): StaffPermissionSet {
  return permissionsFor(user);
}

/**
 * Server-side gate for staff tools. Re-reads the user from the database (role, isActive, permissions)
 * and throws ForbiddenError (403) unless the flag is granted. ADMIN always passes.
 */
export async function requirePermission(key: PermissionKey): Promise<{ user: User; perms: StaffPermissionSet }> {
  const user = await getSessionUser();
  if (!user) throw new ForbiddenError("403 Forbidden: sign in required");
  if (!user.isActive) throw new ForbiddenError("403 Forbidden: this account is switched off");
  const perms = getEffectivePermissions(user);
  if (!perms[key]) throw new ForbiddenError("403 Forbidden: you don't have permission for this");
  return { user, perms };
}

/** Like requirePermission but passes if ANY of the flags is granted. */
export async function requireAnyPermission(...keys: PermissionKey[]): Promise<{ user: User; perms: StaffPermissionSet }> {
  const user = await getSessionUser();
  if (!user || !user.isActive) throw new ForbiddenError("403 Forbidden: sign in required");
  const perms = getEffectivePermissions(user);
  if (!keys.some((k) => perms[k])) throw new ForbiddenError("403 Forbidden: you don't have permission for this");
  return { user, perms };
}

/** The single root owner: the oldest ADMIN account. */
export async function rootAdminId(): Promise<string | null> {
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return admin?.id ?? null;
}

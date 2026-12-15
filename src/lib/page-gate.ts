import "server-only";
import { redirect } from "next/navigation";
import { requireStaff } from "./session";
import { requireAnyPermission, type PermissionKey } from "./rbac";

/** For server pages: sends staff without any of the permissions back to the command center instead of a raw 403. */
export async function pageGate(...keys: PermissionKey[]) {
  await requireStaff();
  try {
    return await requireAnyPermission(...keys);
  } catch {
    redirect("/admin");
  }
}

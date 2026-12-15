import "server-only";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { scrubInternalMessage } from "@/lib/customer-safe";
import { assertServerPerm, type Permission } from "@/lib/access";

export async function guard(serverId: string, perm: Permission) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
  try {
    const access = await assertServerPerm(serverId, user, perm);
    return { user, ...access } as const;
  } catch (err) {
    return { error: NextResponse.json({ error: err instanceof Error ? scrubInternalMessage(err.message) : "Forbidden" }, { status: 403 }) } as const;
  }
}

export function errorJson(err: unknown, status = 500) {
  return NextResponse.json({ error: err instanceof Error ? scrubInternalMessage(err.message) : "Request failed" }, { status });
}

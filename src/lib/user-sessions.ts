import "server-only";
import { headers } from "next/headers";
import { prisma } from "./prisma";

/** One row per signed-in browser; its id travels in the JWT as `sid` so it can be revoked. */
export async function createUserSession(userId: string): Promise<string | undefined> {
  try {
    let ua: string | null = null;
    let ip: string | null = null;
    try {
      const h = await headers();
      ua = h.get("user-agent")?.slice(0, 300) ?? null;
      ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim().slice(0, 64) || null;
    } catch {
      /* no request context */
    }
    const row = await prisma.userSession.create({ data: { userId, userAgent: ua, ip } });
    return row.id;
  } catch {
    return undefined;
  }
}

/** False when the session was revoked or deleted; otherwise bumps lastSeenAt. */
export async function touchUserSession(sid: string): Promise<boolean> {
  const row = await prisma.userSession.findUnique({ where: { id: sid }, select: { revokedAt: true } });
  if (!row || row.revokedAt) return false;
  await prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
  return true;
}

export async function sessionRevoked(sid: string | undefined): Promise<boolean> {
  if (!sid) return false;
  const row = await prisma.userSession.findUnique({ where: { id: sid }, select: { revokedAt: true } });
  return !row || !!row.revokedAt;
}

/* Brute-force guard for the 2FA step: 5 wrong codes → 10-minute lockout (per user, per process). */
const failures = new Map<string, { n: number; until: number }>();
export function secondFactorAllowed(userId: string, now = Date.now()) {
  const f = failures.get(userId);
  return !f || f.n < 5 || f.until < now;
}
export function secondFactorFailed(userId: string, now = Date.now()) {
  const f = failures.get(userId);
  const n = f && f.until > now ? f.n + 1 : 1;
  failures.set(userId, { n, until: now + 10 * 60_000 });
}
export function secondFactorReset(userId: string) {
  failures.delete(userId);
}

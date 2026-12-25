import { createHash } from "node:crypto";
import { authBlocks, authFailures } from "./rate-limit";
import { translate, type Lang } from "./i18n-dict";

/** In-memory (per process) throttle for sign-in, sign-up and password reset: 5 failures per IP or per email block that key for 15 minutes. */
export const AUTH_MAX_FAILURES = 5;
export const AUTH_WINDOW_MS = 15 * 60_000;

export type AuthScope = "login" | "register" | "reset-request" | "reset-submit";
export type AuthKeys = { ip?: string | null; email?: string | null };

function keys(scope: AuthScope, { ip, email }: AuthKeys): string[] {
  const out = [`${scope}:ip:${(ip || "unknown").slice(0, 64)}`];
  const e = (email ?? "").trim().toLowerCase();
  if (e) out.push(`${scope}:email:${createHash("sha256").update(e).digest("hex").slice(0, 32)}`);
  return out;
}

/** Whether any key is currently blocked, and how many seconds remain on the longest block. */
export function checkAuthThrottle(scope: AuthScope, id: AuthKeys, now = Date.now()): { blocked: boolean; retryAfterSec: number } {
  let retryAfterSec = 0;
  for (const k of keys(scope, id)) {
    const b = authBlocks.peek(k, now);
    if (b) retryAfterSec = Math.max(retryAfterSec, Math.ceil((b.start + AUTH_WINDOW_MS - now) / 1000));
  }
  return { blocked: retryAfterSec > 0, retryAfterSec };
}

export type AuthReservation = { blocked: boolean; retryAfterSec: number; release: () => void };

/**
 * Atomically checks the block and, if clear, books one failure per key up front (before any slow bcrypt/db work), so parallel
 * attempts can't all slip under the limit. The 5th booked failure blocks that key for 15 minutes from then. Call `release()` when
 * the attempt turns out fine to give the booked hit back.
 */
export function reserveAuthAttempt(scope: AuthScope, id: AuthKeys, now = Date.now()): AuthReservation {
  const ks = keys(scope, id);
  const { blocked, retryAfterSec } = checkAuthThrottle(scope, id, now);
  if (blocked) return { blocked, retryAfterSec, release: () => undefined };
  const booked = ks.map((k) => {
    const r = authFailures.hit(k, AUTH_WINDOW_MS, now);
    const triggered = r.count >= AUTH_MAX_FAILURES;
    if (triggered) {
      authBlocks.set(k, 1, AUTH_WINDOW_MS, now);
      authFailures.delete(k);
    }
    return { k, start: r.start, triggered };
  });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    for (const { k, start, triggered } of booked) {
      if (triggered) {
        if (authBlocks.peek(k, now)?.start === now) authBlocks.delete(k);
        authFailures.set(k, AUTH_MAX_FAILURES - 1, AUTH_WINDOW_MS, start);
        continue;
      }
      const cur = authFailures.peek(k, now);
      if (!cur || cur.start !== start) continue;
      if (cur.count <= 1) authFailures.delete(k);
      else authFailures.set(k, cur.count - 1, AUTH_WINDOW_MS, start);
    }
  };
  return { blocked: false, retryAfterSec: 0, release };
}

/** Successful sign-in: forget the email's failures and block (the IP key is deliberately left alone). */
export function clearAuthFailures(scope: AuthScope, { email }: { email: string }): void {
  for (const k of keys(scope, { email }).filter((x) => x.includes(":email:"))) {
    authFailures.delete(k);
    authBlocks.delete(k);
  }
}

export function throttleMessage(lang: Lang, retryAfterSec: number): string {
  return translate(lang, "auth.tooManyAttempts", { minutes: Math.max(1, Math.ceil(retryAfterSec / 60)) });
}

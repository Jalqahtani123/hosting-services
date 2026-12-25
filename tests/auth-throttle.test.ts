import { beforeEach, describe, expect, it } from "vitest";
import { AUTH_WINDOW_MS, checkAuthThrottle, clearAuthFailures, reserveAuthAttempt, throttleMessage } from "@/lib/auth-throttle";
import { allowHit, authBlocks, authFailures, RATE_LIMIT_MAX_KEYS, resetRateLimits } from "@/lib/rate-limit";

const T0 = 1_000_000;
const fail = (n: number, ids: { ip?: string; email?: string }, at = T0) => {
  for (let i = 0; i < n; i++) reserveAuthAttempt("login", ids, at);
};

beforeEach(() => resetRateLimits());

describe("auth throttle", () => {
  it("allows 4 failures, blocks on the 5th", () => {
    fail(4, { ip: "1.1.1.1", email: "a@x.test" });
    expect(checkAuthThrottle("login", { ip: "1.1.1.1", email: "a@x.test" }, T0).blocked).toBe(false);
    fail(1, { ip: "1.1.1.1", email: "a@x.test" });
    expect(checkAuthThrottle("login", { ip: "1.1.1.1", email: "a@x.test" }, T0)).toEqual({ blocked: true, retryAfterSec: 900 });
  });

  it("block lasts 15 minutes from the 5th failure, then clears", () => {
    fail(4, { email: "a@x.test" }, T0);
    fail(1, { email: "a@x.test" }, T0 + 600_000);
    expect(checkAuthThrottle("login", { email: "a@x.test" }, T0 + 600_000 + AUTH_WINDOW_MS - 1).blocked).toBe(true);
    expect(checkAuthThrottle("login", { email: "a@x.test" }, T0 + 600_000 + AUTH_WINDOW_MS).blocked).toBe(false);
  });

  it("failures older than 15 minutes do not accumulate", () => {
    fail(4, { email: "a@x.test" }, T0);
    fail(4, { email: "a@x.test" }, T0 + AUTH_WINDOW_MS + 1);
    expect(checkAuthThrottle("login", { email: "a@x.test" }, T0 + AUTH_WINDOW_MS + 2).blocked).toBe(false);
  });

  it("per-IP and per-email limits are independent", () => {
    fail(5, { ip: "9.9.9.9", email: "a@x.test" });
    expect(checkAuthThrottle("login", { ip: "9.9.9.9", email: "other@x.test" }, T0).blocked).toBe(true);
    expect(checkAuthThrottle("login", { ip: "8.8.8.8", email: "a@x.test" }, T0).blocked).toBe(true);
    expect(checkAuthThrottle("login", { ip: "8.8.8.8", email: "other@x.test" }, T0).blocked).toBe(false);
  });

  it("email is normalised and scopes are separate", () => {
    fail(5, { ip: "a", email: "  A@X.test " });
    expect(checkAuthThrottle("login", { ip: "b", email: "a@x.TEST" }, T0).blocked).toBe(true);
    expect(checkAuthThrottle("register", { ip: "b", email: "a@x.test" }, T0).blocked).toBe(false);
  });

  it("a successful sign-in clears the email count but not the IP count", () => {
    fail(4, { ip: "1.1.1.1", email: "a@x.test" });
    clearAuthFailures("login", { email: "a@x.test" });
    fail(1, { ip: "2.2.2.2", email: "a@x.test" });
    expect(checkAuthThrottle("login", { ip: "2.2.2.2", email: "a@x.test" }, T0).blocked).toBe(false);
    fail(1, { ip: "1.1.1.1", email: "b@x.test" });
    expect(checkAuthThrottle("login", { ip: "1.1.1.1", email: "c@x.test" }, T0).blocked).toBe(true);
  });

  it("memory stays bounded", () => {
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS + 500; i++) reserveAuthAttempt("login", { ip: `ip${i}`, email: `u${i}@x.test` }, T0);
    expect(authFailures.size).toBe(RATE_LIMIT_MAX_KEYS);
    expect(authBlocks.size).toBeLessThanOrEqual(RATE_LIMIT_MAX_KEYS);
  });

  it("message rounds minutes up in EN and AR", () => {
    expect(throttleMessage("en", 900)).toBe("Too many attempts. Please wait 15 minutes and try again.");
    expect(throttleMessage("en", 61)).toContain("2 minutes");
    expect(throttleMessage("ar", 900)).toContain("15");
    expect(throttleMessage("ar", 900)).toMatch(/[\u0600-\u06FF]/);
  });

  it("retryAfter counts down mid-window and the block is IP-only when no email is given", () => {
    fail(5, { ip: "7.7.7.7" });
    expect(checkAuthThrottle("login", { ip: "7.7.7.7" }, T0 + 300_000)).toEqual({ blocked: true, retryAfterSec: 600 });
    expect(checkAuthThrottle("login", { ip: "7.7.7.7", email: "fresh@x.test" }, T0 + 300_001).retryAfterSec).toBe(600);
    expect(checkAuthThrottle("login", { ip: "6.6.6.6" }, T0).blocked).toBe(false);
  });

  it("parallel reservations: only 5 get through, the rest are blocked", () => {
    const results = Array.from({ length: 20 }, () => reserveAuthAttempt("login", { ip: "1.1.1.1", email: "a@x.test" }, T0));
    expect(results.filter((r) => !r.blocked)).toHaveLength(5);
  });

  it("release gives a booked hit back, including the one that triggered the block", () => {
    const held = Array.from({ length: 4 }, () => reserveAuthAttempt("login", { email: "a@x.test" }, T0));
    const fifth = reserveAuthAttempt("login", { email: "a@x.test" }, T0);
    expect(checkAuthThrottle("login", { email: "a@x.test" }, T0).blocked).toBe(true);
    fifth.release();
    expect(checkAuthThrottle("login", { email: "a@x.test" }, T0).blocked).toBe(false);
    held[0].release();
    expect(reserveAuthAttempt("login", { email: "a@x.test" }, T0).blocked).toBe(false); // 4 booked
    expect(reserveAuthAttempt("login", { email: "a@x.test" }, T0).blocked).toBe(false); // 5th books and triggers the block
    expect(reserveAuthAttempt("login", { email: "a@x.test" }, T0).blocked).toBe(true);
  });

  it("blocks survive a short-window allowHit sweep at capacity and a flood of unique failure keys", () => {
    fail(5, { ip: "5.5.5.5", email: "a@x.test" });
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS + 50; i++) allowHit(`other:${i}`, 1, 1000, T0 + i);
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS + 50; i++) reserveAuthAttempt("login", { ip: `f${i}`, email: `f${i}@x.test` }, T0 + 1);
    expect(checkAuthThrottle("login", { ip: "5.5.5.5" }, T0 + 2).blocked).toBe(true);
    expect(checkAuthThrottle("login", { email: "a@x.test" }, T0 + 2).blocked).toBe(true);
  });

  it("allowHit sweeps respect each entry's own window", () => {
    allowHit("long", 1, 60_000, T0);
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 1; i++) allowHit(`short:${i}`, 1, 10, T0);
    allowHit("trigger", 1, 10, T0 + 20); // at capacity: sweeps the expired short entries only
    expect(allowHit("long", 1, 60_000, T0 + 30)).toBe(false); // still counted: the long window was not swept away
  });
});

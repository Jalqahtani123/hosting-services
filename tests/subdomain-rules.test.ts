import { describe, expect, it } from "vitest";
import { describeRetry, normalizeSubdomainInput, renameQuota, RENAME_LIMIT, RENAME_WINDOW_MS, validateSubdomain } from "@/lib/subdomain-rules";

describe("validateSubdomain", () => {
  it("accepts 3–24 chars of a-z0-9-", () => {
    for (const ok of ["abc", "my-server", "a1b2c3", "x".repeat(24)]) expect(validateSubdomain(ok)).toBeNull();
  });
  it("rejects bad length, characters and dashes", () => {
    expect(validateSubdomain("ab")).toMatch(/3–24/);
    expect(validateSubdomain("x".repeat(25))).toMatch(/3–24/);
    expect(validateSubdomain("My-Server")).toMatch(/lowercase/);
    expect(validateSubdomain("my_server")).toMatch(/lowercase/);
    expect(validateSubdomain("my.server")).toMatch(/lowercase/);
    expect(validateSubdomain("-abc")).toMatch(/dash/);
    expect(validateSubdomain("abc-")).toMatch(/dash/);
    expect(validateSubdomain("ab--cd")).toMatch(/Two dashes/);
  });
  it("blocks reserved words", () => {
    for (const r of ["www", "admin", "play", "api", "mail", "lobby", "driftpvp"]) expect(validateSubdomain(r)).toMatch(/reserved/);
  });
  it("lets admin tools keep a longer limit", () => {
    expect(validateSubdomain("x".repeat(30), 32)).toBeNull();
  });
  it("normalizes typed input", () => {
    expect(normalizeSubdomainInput("My Server_1!")).toBe("myserver1");
  });
});

describe("renameQuota", () => {
  const now = 1_000_000_000_000;
  it("allows up to the limit per rolling day", () => {
    expect(renameQuota([], now)).toEqual({ allowed: true, remaining: RENAME_LIMIT, retryAt: null });
    expect(renameQuota([now - 1000, now - 2000], now)).toMatchObject({ allowed: true, remaining: 1 });
  });
  it("blocks the 4th change and says when it frees up", () => {
    const priors = [now - 3_600_000, now - 7_200_000, now - 10_800_000];
    const q = renameQuota(priors, now);
    expect(q.allowed).toBe(false);
    expect(q.retryAt).toBe(now - 10_800_000 + RENAME_WINDOW_MS);
  });
  it("ignores renames older than 24 h", () => {
    expect(renameQuota([now - RENAME_WINDOW_MS - 1, now - RENAME_WINDOW_MS - 5, now - RENAME_WINDOW_MS - 9], now).allowed).toBe(true);
  });
  it("describes the wait", () => {
    expect(describeRetry(now + 30_000, now)).toBe("1 minute");
    expect(describeRetry(now + 45 * 60_000, now)).toBe("45 minutes");
    expect(describeRetry(now + 5 * 3_600_000, now)).toBe("5 hours");
  });
});

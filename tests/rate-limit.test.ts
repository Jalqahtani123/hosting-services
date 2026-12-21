import { beforeEach, describe, expect, it } from "vitest";
import { RATE_LIMIT_MAX_KEYS, allowHit, rateLimitSize, resetRateLimits } from "@/lib/rate-limit";

beforeEach(resetRateLimits);

describe("allowHit", () => {
  it("allows up to the limit inside a window, then blocks until it rolls over", () => {
    for (let i = 0; i < 3; i++) expect(allowHit("k", 3, 1000, 0)).toBe(true);
    expect(allowHit("k", 3, 1000, 500)).toBe(false);
    expect(allowHit("k", 3, 1000, 1000)).toBe(true);
  });
  it("evicts the oldest entries when full instead of forgetting every counter", () => {
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS; i++) allowHit(`k${i}`, 1, 60_000, i);
    expect(rateLimitSize()).toBe(RATE_LIMIT_MAX_KEYS);
    allowHit("a-new-key", 1, 60_000, RATE_LIMIT_MAX_KEYS);
    expect(rateLimitSize()).toBe(RATE_LIMIT_MAX_KEYS);
    // a recent key is still counted (its second hit is refused), the oldest one was dropped (counts as fresh)
    expect(allowHit(`k${RATE_LIMIT_MAX_KEYS - 1}`, 1, 60_000, RATE_LIMIT_MAX_KEYS + 1)).toBe(false);
    expect(allowHit("k0", 1, 60_000, RATE_LIMIT_MAX_KEYS + 1)).toBe(true);
  });
  it("drops expired windows first when full", () => {
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS; i++) allowHit(`k${i}`, 1, 1000, 0);
    allowHit("fresh", 1, 1000, 5000);
    expect(rateLimitSize()).toBe(1);
  });
});

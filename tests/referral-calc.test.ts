import { describe, expect, it } from "vitest";
import { referralEarnings } from "@/lib/referral-calc";

describe("referralEarnings", () => {
  it("multiplies and clamps", () => {
    expect(referralEarnings(5, 500)).toBe(2500);
    expect(referralEarnings(99, 100)).toBe(2000);
    expect(referralEarnings(-3, 100)).toBe(0);
    expect(referralEarnings(NaN, 100)).toBe(0);
    expect(referralEarnings(2, -50)).toBe(0);
  });
});

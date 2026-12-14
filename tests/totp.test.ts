import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateBackupCodes, hashBackupCode, hotp, totp, verifyTotp, otpauthUrl } from "@/lib/totp-core";

// RFC 6238 Appendix B seed "12345678901234567890" (SHA-1)
const SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it("round-trips base32", () => {
    expect(base32Decode(SECRET).toString()).toBe("12345678901234567890");
    expect(SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });
  it("matches RFC 4226 / 6238 vectors", () => {
    expect(hotp(SECRET, 0)).toBe("755224");
    expect(hotp(SECRET, 1)).toBe("287082");
    expect(totp(SECRET, 59_000)).toBe("287082");
    expect(totp(SECRET, 1111111109_000)).toBe("081804");
    expect(totp(SECRET, 1234567890_000)).toBe("005924");
  });
  it("accepts ±1 step and rejects others", () => {
    const t = 1234567890_000;
    expect(verifyTotp(SECRET, totp(SECRET, t - 30_000), t)).not.toBeNull();
    expect(verifyTotp(SECRET, totp(SECRET, t + 30_000), t)).not.toBeNull();
    expect(verifyTotp(SECRET, totp(SECRET, t - 90_000), t)).toBeNull();
    expect(verifyTotp(SECRET, "12345", t)).toBeNull();
    expect(verifyTotp(SECRET, "abcdef", t)).toBeNull();
  });
  it("makes backup codes and URIs", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(hashBackupCode(` ${codes[0].toUpperCase()} `)).toBe(hashBackupCode(codes[0]));
    expect(otpauthUrl(SECRET, "a@b.c", "Drift Host")).toContain("otpauth://totp/Drift%20Host%3Aa%40b.c?secret=");
  });
});

import { describe, expect, it } from "vitest";
import { cleanNote, isEmail, maskEmail, MAX_WALLET_MOVE_MINOR, normalizeEmail, parseAdminCreditInput, parseAmountMinor, parseTransferInput, transferInNote, transferOutNote, transferReference } from "@/lib/wallet-transfer";

describe("parseAmountMinor", () => {
  it("converts whole and decimal amounts to minor units", () => {
    expect(parseAmountMinor("50")).toEqual({ ok: true, minor: 5000 });
    expect(parseAmountMinor(12.34)).toEqual({ ok: true, minor: 1234 });
    expect(parseAmountMinor(" 0.01 ")).toEqual({ ok: true, minor: 1 });
  });
  it("rejects zero, negatives, junk, 3 decimals and oversized amounts", () => {
    for (const bad of [0, -5, "", "abc", NaN, null, undefined, "1.005"]) expect(parseAmountMinor(bad).ok).toBe(false);
    expect(parseAmountMinor(MAX_WALLET_MOVE_MINOR / 100 + 1).ok).toBe(false);
  });
});

describe("email helpers", () => {
  it("normalizes and validates", () => {
    expect(normalizeEmail("  Sam@Example.COM ")).toBe("sam@example.com");
    expect(normalizeEmail(42)).toBe("");
    expect(isEmail("a@b.co")).toBe(true);
    expect(isEmail("not-an-email")).toBe(false);
    expect(isEmail("a b@c.de")).toBe(false);
  });
  it("masks the local part", () => {
    expect(maskEmail("jassem@example.com")).toBe("j****m@example.com");
    expect(maskEmail("ab@example.com")).toBe("a**@example.com");
    expect(maskEmail("nonsense")).toBe("an account");
    expect(maskEmail("jassem@example.com")).not.toContain("jassem");
  });
});

describe("parseTransferInput", () => {
  it("accepts a valid transfer and lower-cases the email", () => {
    expect(parseTransferInput({ email: " Friend@Example.com", amountMajor: "25", note: "  for  the  server " })).toEqual({ ok: true, email: "friend@example.com", amountMinor: 2500, note: "for the server" });
  });
  it("rejects missing or invalid emails and bad amounts", () => {
    expect(parseTransferInput({ email: "", amountMajor: 5 }).ok).toBe(false);
    expect(parseTransferInput({ email: "nope", amountMajor: 5 }).ok).toBe(false);
    expect(parseTransferInput({ email: "a@b.co", amountMajor: 0 }).ok).toBe(false);
    expect(parseTransferInput({ email: "a@b.co", amountMajor: -1 }).ok).toBe(false);
  });
});

describe("parseAdminCreditInput", () => {
  it("requires a reason and defaults to a credit", () => {
    expect(parseAdminCreditInput({ email: "a@b.co", amountMajor: 10, note: "goodwill" })).toEqual({ ok: true, email: "a@b.co", amountMinor: 1000, direction: "credit", note: "goodwill" });
    expect(parseAdminCreditInput({ email: "a@b.co", amountMajor: 10, note: "  " }).ok).toBe(false);
    expect(parseAdminCreditInput({ email: "a@b.co", amountMajor: 10, direction: "debit", note: "fix" })).toMatchObject({ ok: true, direction: "debit" });
  });
  it("never trusts an unknown direction", () => {
    expect(parseAdminCreditInput({ email: "a@b.co", amountMajor: 10, direction: "mint", note: "x" })).toMatchObject({ ok: true, direction: "credit" });
  });
});

describe("notes and references", () => {
  it("builds ledger notes; the receiver only sees a masked sender", () => {
    expect(transferOutNote("friend@example.com", "thanks")).toBe("Transfer to friend@example.com: thanks");
    expect(transferInNote("jassem@example.com", null)).toBe("Transfer from j****m@example.com");
    expect(cleanNote("x".repeat(500))?.length).toBe(200);
  });
  it("makes a short shared reference", () => {
    expect(transferReference(() => "abcdef01-2345-6789")).toBe("TR-ABCDEF0123");
    expect(transferReference()).toMatch(/^TR-[0-9A-F]{10}$/);
  });
});

import { describe, expect, it } from "vitest";
import { amountInputToMinor, headroomState, walletHeadroom } from "@/lib/wallet-headroom";
import { onlineAmountError } from "@/lib/gateways";

describe("walletHeadroom", () => {
  it("is null without a cap (unlimited)", () => {
    expect(walletHeadroom(4000, null)).toBeNull();
    expect(walletHeadroom(4000, undefined)).toBeNull();
    expect(walletHeadroom(4000, Number.NaN)).toBeNull();
    expect(walletHeadroom(4000, Infinity)).toBeNull();
  });
  it("is cap minus balance, clamped at 0", () => {
    expect(walletHeadroom(4000, 10000)).toBe(6000);
    expect(walletHeadroom(10000, 10000)).toBe(0);
    expect(walletHeadroom(12000, 10000)).toBe(0);
    expect(walletHeadroom(0, 10000)).toBe(10000);
  });
  it("guards bad balances and stays integer", () => {
    expect(walletHeadroom(Number.NaN, 10000)).toBe(10000);
    expect(walletHeadroom(-500, 10000)).toBe(10500);
    expect(Number.isInteger(walletHeadroom(100.7, 1000.9))).toBe(true);
  });
  it("matches the amount that onlineAmountError still accepts", () => {
    const opts = { min: 100, maxOrder: null, maxWalletCap: 10000, balance: 4000, currency: "QAR", format: (n: number) => String(n) };
    const room = walletHeadroom(4000, 10000)!;
    expect(onlineAmountError(room, opts)).toBeNull();
    expect(onlineAmountError(room + 1, opts)).toContain(`You can add up to ${room} right now`);
  });
});

describe("headroomState", () => {
  it("full when no room", () => {
    expect(headroomState(0, 500)).toBe("full");
    expect(headroomState(0, null)).toBe("full");
  });
  it("over only when the amount exceeds the room", () => {
    expect(headroomState(6000, 6001)).toBe("over");
    expect(headroomState(6000, 6000)).toBe("ok");
    expect(headroomState(6000, 100)).toBe("ok");
  });
  it("ok without a usable amount", () => {
    expect(headroomState(6000, null)).toBe("ok");
    expect(headroomState(6000, undefined)).toBe("ok");
    expect(headroomState(6000, Number.NaN)).toBe("ok");
  });
});

describe("amountInputToMinor", () => {
  it("parses major-unit strings", () => {
    expect(amountInputToMinor("60")).toBe(6000);
    expect(amountInputToMinor(" 12.5 ")).toBe(1250);
  });
  it("rejects empty, non-numeric, zero and negative input", () => {
    for (const v of ["", "  ", "abc", "0", "-5", "Infinity"]) expect(amountInputToMinor(v)).toBeNull();
  });
});

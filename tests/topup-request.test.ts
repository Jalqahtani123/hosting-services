import { describe, expect, it } from "vitest";
import { amountLabel, canResolveTopup, discordTicketMessage, generateTopupCode, MAX_APPROVE_MINOR, parseTopupInput, TOPUP_CODE_ALPHABET, TOPUP_CODE_RE, topupEmbed } from "@/lib/topup-request";

describe("generateTopupCode", () => {
  it("makes DP-XXXX codes from the look-alike-free alphabet", () => {
    for (let i = 0; i < 500; i++) expect(generateTopupCode()).toMatch(TOPUP_CODE_RE);
    expect(TOPUP_CODE_ALPHABET).not.toMatch(/[01IO]/);
    expect(TOPUP_CODE_ALPHABET).toHaveLength(32);
  });
  it("is deterministic for given bytes and uses every position", () => {
    expect(generateTopupCode(() => Uint8Array.from([0, 1, 2, 3]))).toBe("DP-ABCD");
    expect(generateTopupCode(() => Uint8Array.from([255, 255, 255, 255]))).toBe("DP-9999");
  });
  it("produces well-spread codes (no accidental collisions in 2,000 draws is the norm for ~1M codes)", () => {
    const seen = new Set(Array.from({ length: 2000 }, () => generateTopupCode()));
    expect(seen.size).toBeGreaterThan(1990);
  });
});

describe("parseTopupInput", () => {
  it("accepts a method with an amount (major units become minor units)", () => {
    expect(parseTopupInput({ method: "BANK_TRANSFER", amountMajor: "50" })).toEqual({ ok: true, method: "BANK_TRANSFER", amountMinor: 5000 });
    expect(parseTopupInput({ method: "DISCORD_TICKET", amountMajor: 12.5 })).toEqual({ ok: true, method: "DISCORD_TICKET", amountMinor: 1250 });
  });
  it("'Ask in ticket' needs no amount and stores null", () => {
    expect(parseTopupInput({ method: "DISCORD_TICKET", askInTicket: true })).toEqual({ ok: true, method: "DISCORD_TICKET", amountMinor: null });
  });
  it.each([
    [{ method: "CASH", amountMajor: 10 }],
    [{ method: undefined, amountMajor: 10 }],
    [{ method: "BANK_TRANSFER" }],
    [{ method: "BANK_TRANSFER", amountMajor: "" }],
    [{ method: "BANK_TRANSFER", amountMajor: "abc" }],
    [{ method: "BANK_TRANSFER", amountMajor: -5 }],
    [{ method: "BANK_TRANSFER", amountMajor: 0 }],
    [{ method: "BANK_TRANSFER", amountMajor: 1.005 }],
    [{ method: "BANK_TRANSFER", amountMajor: MAX_APPROVE_MINOR }],
  ])("rejects %j", (input) => {
    expect(parseTopupInput(input as never).ok).toBe(false);
  });
  it("ignores any client-sent status: the parsed result has no status field at all", () => {
    const r = parseTopupInput({ method: "BANK_TRANSFER", amountMajor: 10, status: "APPROVED" } as never);
    expect(r.ok && "status" in r).toBe(false);
  });
});

describe("messages", () => {
  const base = { code: "DP-7K3M", email: "cust@example.com", amountMinor: 5000, method: "BANK_TRANSFER" as const, currency: "QAR" };
  it("the Discord ticket message carries code, email, amount and method", () => {
    const t = discordTicketMessage(base);
    expect(t).toContain("Order Code: DP-7K3M");
    expect(t).toContain("Email: cust@example.com");
    expect(t).toContain("Amount: 50 QAR");
    expect(t).toContain("Method: Website ticket");
  });
  it("an ask-in-ticket request says the amount is agreed there", () => {
    expect(discordTicketMessage({ ...base, amountMinor: null })).toContain("To be agreed in the ticket");
    expect(amountLabel(null, "QAR")).toBe("To be agreed in the ticket");
  });
});

describe("topupEmbed", () => {
  const e = topupEmbed({ code: "DP-7K3M", name: "Sam", email: "cust@example.com", amountMinor: 5000, method: "DISCORD_TICKET", currency: "QAR", adminUrl: "https://panel.example.test/admin" });
  const field = (n: string) => e.fields.find((f) => f.name === n)?.value;
  it("has every required field, a PENDING status and a direct /admin link", () => {
    expect(e.title).toContain("DP-7K3M");
    expect(field("Order Code")).toBe("DP-7K3M");
    expect(field("Customer")).toBe("Sam\ncust@example.com");
    expect(field("Requested Amount")).toBe("50 QAR");
    expect(field("Method")).toBe("Discord ticket");
    expect(field("Status")).toBe("PENDING");
    expect(field("Review")).toBe("https://panel.example.test/admin");
    expect(e.description).toContain("https://panel.example.test/admin");
  });
  it("shows 'Ask in ticket' amounts and customers without a name", () => {
    const x = topupEmbed({ code: "DP-AAAA", name: null, email: "a@b.test", amountMinor: null, method: "BANK_TRANSFER", currency: "QAR", adminUrl: "https://p.test/admin" });
    expect(x.fields.find((f) => f.name === "Requested Amount")?.value).toBe("To be agreed in the ticket");
    expect(x.fields.find((f) => f.name === "Customer")?.value).toBe("a@b.test");
  });
});

describe("canResolveTopup", () => {
  it("only pending requests can be approved or rejected", () => {
    expect(canResolveTopup("PENDING")).toBe(true);
    expect(canResolveTopup("APPROVED")).toBe(false);
    expect(canResolveTopup("REJECTED")).toBe(false);
  });
});

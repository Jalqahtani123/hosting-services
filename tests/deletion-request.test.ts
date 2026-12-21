import { describe, expect, it } from "vitest";
import { canResolve, classifyDeletion, deletionRequestBody, DELETION_REQUEST_TITLE } from "@/lib/deletion-request";

const empty = { walletBalance: 0, lifetimeSpend: 0, paidPayments: 0, activeServers: 0 };

describe("classifyDeletion", () => {
  it("an account with nothing on it is empty (plain confirmation is enough)", () => {
    expect(classifyDeletion(empty)).toEqual({ protected: false, reasons: [] });
  });
  it.each([
    [{ walletBalance: 1 }, "wallet balance"],
    [{ lifetimeSpend: 500 }, "lifetime spend / payment history"],
    [{ paidPayments: 1 }, "lifetime spend / payment history"],
    [{ activeServers: 2 }, "2 active servers"],
    [{ activeServers: 1 }, "1 active server"],
  ])("%j makes the account protected (%s)", (patch, label) => {
    const r = classifyDeletion({ ...empty, ...patch });
    expect(r.protected).toBe(true);
    expect(r.reasons).toContain(label);
  });
  it("lists every reason that applies", () => {
    expect(classifyDeletion({ walletBalance: 100, lifetimeSpend: 900, paidPayments: 2, activeServers: 3 }).reasons).toHaveLength(3);
  });
});

describe("deletionRequestBody", () => {
  it("contains the exact sentence, the reason, the exact balance and value, and says nothing is deleted without consent", () => {
    const body = deletionRequestBody("Chargeback fraud", { walletBalance: 12345, lifetimeSpend: 99900, activeServers: 2 }, "QAR");
    expect(DELETION_REQUEST_TITLE).toBe("The owner has requested to delete your account");
    expect(body).toContain("The owner has requested to delete your account.");
    expect(body).toContain("Reason: Chargeback fraud");
    expect(body).toContain("123.45");
    expect(body).toContain("999 QAR");
    expect(body).toContain("Active servers: 2");
    expect(body).toMatch(/Agree or Decline/);
    expect(body).toMatch(/Nothing is deleted unless you agree/);
  });
});

describe("canResolve", () => {
  it("only a pending request can be answered or cancelled", () => {
    expect(canResolve("PENDING")).toBe(true);
    for (const s of ["APPROVED", "DECLINED", "CANCELLED"] as const) expect(canResolve(s)).toBe(false);
  });
});

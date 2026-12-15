import { describe, expect, it } from "vitest";
import { DEFAULT_PUBLIC_IP, desiredPublicIp, isStaleNodeIp, repairedNodeIp } from "@/lib/node-ip";

describe("node public IP repair rule", () => {
  it("defaults to the DriftPVP IP", () => {
    expect(DEFAULT_PUBLIC_IP).toBe("130.94.60.160");
    expect(desiredPublicIp(undefined)).toBe("130.94.60.160");
    expect(desiredPublicIp("  ")).toBe("130.94.60.160");
    expect(desiredPublicIp("not-an-ip")).toBe("130.94.60.160");
    expect(desiredPublicIp("999.1.1.1")).toBe("130.94.60.160");
  });
  it("uses a valid PUBLIC_IP env when set", () => {
    expect(desiredPublicIp(" 198.51.100.7 ")).toBe("198.51.100.7");
  });
  it("repairs empty, loopback and the retired IP", () => {
    for (const stale of ["", "127.0.0.1", "204.40.203.20", null, undefined]) {
      expect(isStaleNodeIp(stale)).toBe(true);
      expect(repairedNodeIp(stale, undefined)).toBe("130.94.60.160");
    }
    expect(repairedNodeIp("127.0.0.1", "198.51.100.7")).toBe("198.51.100.7");
  });
  it("never overrides an admin-chosen IP", () => {
    expect(isStaleNodeIp("198.51.100.9")).toBe(false);
    expect(repairedNodeIp("198.51.100.9", undefined)).toBeNull();
    expect(repairedNodeIp("198.51.100.9", "203.0.113.5")).toBeNull();
  });
  it("is idempotent", () => {
    expect(repairedNodeIp("130.94.60.160", undefined)).toBeNull();
  });
});

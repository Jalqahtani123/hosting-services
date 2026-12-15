import { describe, expect, it } from "vitest";
import { dnsBadgeModel } from "@/lib/dns-badge";

describe("dns badge wording", () => {
  it("ACTIVE is DNS Live", () => {
    expect(dnsBadgeModel({ status: "ACTIVE", isStaff: false })).toMatchObject({ tone: "live", label: "DNS Live" });
  });
  it("Cloudflare off / never synced is neutral, never a waiting state", () => {
    for (const status of ["DISABLED", null, undefined]) {
      const m = dnsBadgeModel({ status, isStaff: false });
      expect(m.tone).toBe("neutral");
      expect(m.label).toBe("DNS automation off — players use IP:port");
      expect(m.label.toLowerCase()).not.toContain("pending");
    }
  });
  it("PENDING (checkout sync running or timed out) is a syncing state, never 'automation off'", () => {
    for (const isStaff of [true, false]) {
      expect(dnsBadgeModel({ status: "PENDING", isStaff })).toMatchObject({ tone: "syncing", label: "Syncing DNS — use IP:port meanwhile" });
    }
  });
  it("ERROR shows the message to staff and a calm note to customers", () => {
    expect(dnsBadgeModel({ status: "ERROR", error: "Zone not found", isStaff: true }).label).toContain("Zone not found");
    const c = dnsBadgeModel({ status: "ERROR", error: "Zone not found", isStaff: false });
    expect(c.label).not.toContain("Zone not found");
    expect(c.tone).toBe("error");
  });
  it("only shows a syncing state while a sync is in flight", () => {
    expect(dnsBadgeModel({ status: null, syncing: true, isStaff: false }).tone).toBe("syncing");
    expect(dnsBadgeModel({ status: "ACTIVE", syncing: true, isStaff: true }).tone).toBe("syncing");
  });
});

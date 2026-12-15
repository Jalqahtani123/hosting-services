import { describe, expect, it } from "vitest";
import { adoptReportedPort, ownerPortConflict, bedrockPortFor, customerRangeForNode, isCustomerPort, isOwnerReservedPort, pickCustomerPortPair, portPoolConfig } from "@/lib/ports";

const pool = portPoolConfig({});

describe("customer port pool", () => {
  it("defaults to 25600–25699 TCP and 19160–19259 UDP", () => {
    expect(pool).toMatchObject({ start: 25600, end: 25699, bedrockStart: 19160, bedrockEnd: 19259 });
    expect(bedrockPortFor(25600, pool.start, pool.bedrockStart)).toBe(19160);
    expect(bedrockPortFor(25699, pool.start, pool.bedrockStart)).toBe(19259);
  });
  it("reserves everything below 25600 for owner / network servers", () => {
    expect(isOwnerReservedPort(25565, pool)).toBe(true);
    expect(isOwnerReservedPort(25599, pool)).toBe(true);
    expect(isOwnerReservedPort(25600, pool)).toBe(false);
    expect(isCustomerPort(25565, pool)).toBe(false);
    expect(isCustomerPort(25650, pool)).toBe(true);
    expect(isCustomerPort(25700, pool)).toBe(false);
  });
  it("clamps a node's range into the customer pool", () => {
    expect(customerRangeForNode({ portRangeFrom: 25565, portRangeTo: 25665 }, pool)).toEqual({ from: 25600, to: 25665 });
    expect(customerRangeForNode({ portRangeFrom: 25000, portRangeTo: 25500 }, pool)).toBeNull();
  });
  it("picks the lowest free pair, honours a free preferred port, never an owner port", () => {
    const range = { from: 25600, to: 25699 };
    expect(pickCustomerPortPair(new Set(), new Set(), range, pool)).toEqual({ port: 25600, bedrockPort: 19160 });
    expect(pickCustomerPortPair(new Set([25600, 25601]), new Set(), range, pool)).toEqual({ port: 25602, bedrockPort: 19162 });
    expect(pickCustomerPortPair(new Set(), new Set([19160]), range, pool)).toEqual({ port: 25601, bedrockPort: 19161 });
    expect(pickCustomerPortPair(new Set(), new Set(), range, pool, 25650)).toEqual({ port: 25650, bedrockPort: 19210 });
    expect(pickCustomerPortPair(new Set(), new Set(), range, pool, 25565)?.port).toBe(25600);
    const full = new Set(Array.from({ length: 100 }, (_, i) => 25600 + i));
    expect(pickCustomerPortPair(full, new Set(), range, pool)).toBeNull();
  });
  it("reads env overrides", () => {
    expect(portPoolConfig({ PORT_RANGE_START: "30000", PORT_RANGE_END: "30009", BEDROCK_PORT_RANGE_START: "40000" })).toMatchObject({ start: 30000, end: 30009, bedrockStart: 40000, bedrockEnd: 40009 });
  });
  it("never adopts a backend-reported port outside the customer pool", () => {
    expect(adoptReportedPort(25610, 25565, pool)).toBe(25610);
    expect(adoptReportedPort(25610, 25620, pool)).toBe(25620);
    expect(adoptReportedPort(25610, null, pool)).toBe(25610);
    expect(adoptReportedPort(null, 25565, pool)).toBeNull();
  });
  it("blocks owner ports on customer-owned servers only", () => {
    expect(ownerPortConflict(25565, false, pool)).toMatch(/reserved/);
    expect(ownerPortConflict(25565, true, pool)).toBeNull();
    expect(ownerPortConflict(25650, false, pool)).toBeNull();
    expect(ownerPortConflict(null, false, pool)).toBeNull();
  });
});

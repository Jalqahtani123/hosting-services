import { describe, expect, it } from "vitest";
import { outsidePoolWarning, portPoolConfig, portPoolView } from "@/lib/ports";

const pool = portPoolConfig({});
const view = portPoolView(
  [
    { id: "n1", portRangeFrom: 25600, portRangeTo: 25649 },
    { id: "bad", portRangeFrom: 1000, portRangeTo: 2000 },
  ],
  pool,
);

describe("outsidePoolWarning", () => {
  it("is silent inside the global pool and for empty / invalid input", () => {
    for (const p of [25600, 25650, 25699]) expect(outsidePoolWarning(p, view)).toBeNull();
    for (const p of [0, NaN, 1.5, "25565", null, undefined]) expect(outsidePoolWarning(p, view)).toBeNull();
  });
  it("warns outside the global pool with the pool bounds", () => {
    expect(outsidePoolWarning(25565, view)).toBe("Outside customer pool 25600–25699 — players may not reach it");
    expect(outsidePoolWarning(25700, view, null)).toContain("25600–25699");
  });
  it("uses the node's clamped customer range when a node is chosen", () => {
    expect(outsidePoolWarning(25640, view, "n1")).toBeNull();
    expect(outsidePoolWarning(25660, view, "n1")).toBe("Outside customer pool 25600–25649 — players may not reach it");
  });
  it("warns for any port on a node with no customer range, and falls back for unknown nodes", () => {
    expect(outsidePoolWarning(25600, view, "bad")).toContain("Outside customer pool");
    expect(outsidePoolWarning(25600, view, "ghost")).toBeNull();
  });
});

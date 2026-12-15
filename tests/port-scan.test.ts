import { describe, expect, it } from "vitest";
import { mergeClaims, nextFreeCustomerPort, zoneFor } from "@/lib/port-scan-core";
import { portPoolConfig } from "@/lib/ports";

const pool = portPoolConfig({});

describe("multi-source port scan", () => {
  it("classifies owner vs customer zones", () => {
    expect(zoneFor(25565, "tcp", pool)).toBe("owner");
    expect(zoneFor(25600, "tcp", pool)).toBe("customer");
    expect(zoneFor(26000, "tcp", pool)).toBe("outside");
    expect(zoneFor(19132, "udp", pool)).toBe("owner");
    expect(zoneFor(19160, "udp", pool)).toBe("customer");
  });
  it("treats a DB server and its own Crafty runtime as one claim, flags real collisions", () => {
    const rows = mergeClaims(
      [
        { port: 25600, protocol: "tcp", source: "database", label: "SMP", serverId: "a" },
        { port: 25600, protocol: "tcp", source: "crafty", label: "cust_a", serverId: "a" },
        { port: 25601, protocol: "tcp", source: "database", label: "B", serverId: "b" },
        { port: 25601, protocol: "tcp", source: "crafty", label: "Unknown Crafty server" },
        { port: 25565, protocol: "tcp", source: "crafty", label: "Velocity" },
      ],
      pool,
    );
    expect(rows.find((r) => r.port === 25600)!.conflict).toBe(false);
    expect(rows.find((r) => r.port === 25601)!.conflict).toBe(true);
    expect(rows.find((r) => r.port === 25565)).toMatchObject({ zone: "owner", conflict: false });
  });
  it("finds the next free customer pair across every source", () => {
    const rows = mergeClaims(
      [
        { port: 25600, protocol: "tcp", source: "database", label: "A", serverId: "a" },
        { port: 25601, protocol: "tcp", source: "docker", label: "stray" },
        { port: 19162, protocol: "udp", source: "docker", label: "bedrock" },
      ],
      pool,
    );
    expect(nextFreeCustomerPort(rows, pool)).toEqual({ port: 25603, bedrockPort: 19163 });
  });
});

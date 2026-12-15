import { describe, expect, it } from "vitest";
import { aRecord, srvRecord } from "@/lib/dns-payload";
import { bedrockPortFor, portPoolConfig } from "@/lib/ports";

describe("Cloudflare DNS payloads", () => {
  it("builds an unproxied A record with TTL 60", () => {
    expect(aRecord("MyServer", "driftpvp.fun", "204.40.203.20")).toMatchObject({ type: "A", name: "myserver.driftpvp.fun", content: "204.40.203.20", ttl: 60, proxied: false });
  });

  it("builds the _minecraft._tcp SRV record pointing at the assigned port", () => {
    expect(srvRecord("myserver", "driftpvp.fun", 25571)).toMatchObject({
      type: "SRV",
      name: "_minecraft._tcp.myserver.driftpvp.fun",
      ttl: 60,
      data: { priority: 0, weight: 5, port: 25571, target: "myserver.driftpvp.fun" },
    });
  });
});

describe("port pool", () => {
  it("pairs every Java port with a unique Bedrock UDP port", () => {
    expect(bedrockPortFor(25565, 25565, 19132)).toBe(19132);
    expect(bedrockPortFor(25570, 25565, 19132)).toBe(19137);
    const ports = new Set(Array.from({ length: 36 }, (_, i) => bedrockPortFor(25565 + i, 25565, 19132)));
    expect(ports.size).toBe(36);
  });

  it("reads env ranges with safe defaults", () => {
    const old = { ...process.env };
    delete process.env.PORT_RANGE_START;
    delete process.env.PORT_RANGE_END;
    delete process.env.BEDROCK_PORT_RANGE_START;
    delete process.env.BEDROCK_PORT_RANGE_END;
    expect(portPoolConfig()).toMatchObject({ start: 25600, end: 25699, bedrockStart: 19160, bedrockEnd: 19259 });
    process.env.PORT_RANGE_START = "30000";
    process.env.PORT_RANGE_END = "29000";
    expect(portPoolConfig()).toMatchObject({ start: 30000, end: 30000 });
    process.env = old;
  });
});

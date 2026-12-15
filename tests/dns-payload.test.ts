import { describe, expect, it } from "vitest";
import { aRecord, DNS_SYNC_TIMEOUT_MS, fqdn, srvRecord } from "@/lib/dns-payload";

describe("DNS payloads for <name>.driftpvp.fun", () => {
  it("A record: name → node IP, TTL 60, not proxied", () => {
    expect(aRecord("Mine", "driftpvp.fun", "130.94.60.160")).toEqual({ type: "A", name: "mine.driftpvp.fun", content: "130.94.60.160", ttl: 60, proxied: false, comment: "mc-hosting: game server" });
  });
  it("SRV record: _minecraft._tcp.<fqdn> → customer port, target <fqdn>, TTL 60", () => {
    expect(srvRecord("mine", "driftpvp.fun", 25612)).toEqual({
      type: "SRV",
      name: "_minecraft._tcp.mine.driftpvp.fun",
      ttl: 60,
      data: { priority: 0, weight: 5, port: 25612, target: "mine.driftpvp.fun" },
      comment: "mc-hosting: game server",
    });
  });
  it("a rename produces records for the new name only", () => {
    expect(aRecord("new", "driftpvp.fun", "1.1.1.1").name).toBe("new.driftpvp.fun");
    expect(srvRecord("new", "driftpvp.fun", 25600).data.target).toBe("new.driftpvp.fun");
    expect(fqdn("A", "Driftpvp.FUN")).toBe("a.driftpvp.fun");
  });
  it("caps the request wait at ~6 s", () => {
    expect(DNS_SYNC_TIMEOUT_MS).toBe(6000);
  });
});

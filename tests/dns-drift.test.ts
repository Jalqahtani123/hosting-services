import { describe, expect, it } from "vitest";
import { DNS_COMMENT, DNS_PENDING_STALE_MS, diffDns, orphanIds, serversToRepair, stalePendingDnsIds, type CfRecord, type DesiredServer } from "@/lib/dns-drift";
import { dnsToast } from "@/lib/dns-payload";

const D = "example.com";
const srv = (o: Partial<DesiredServer> & { serverId: string; subdomain: string }): DesiredServer => ({ name: o.subdomain, ip: "1.2.3.4", port: 25600, ...o });
const a = (sub: string, ip: string, id = `a-${sub}`): CfRecord => ({ id, type: "A", name: `${sub}.${D}`, content: ip, comment: DNS_COMMENT });
const s = (sub: string, port: number, id = `s-${sub}`): CfRecord => ({ id, type: "SRV", name: `_minecraft._tcp.${sub}.${D}`, data: { port }, comment: DNS_COMMENT });

describe("DNS drift diff", () => {
  it("reports nothing when records match", () => {
    expect(diffDns([srv({ serverId: "1", subdomain: "one", dnsARecordId: "a-one", dnsSrvRecordId: "s-one" })], [a("one", "1.2.3.4"), s("one", 25600)], D)).toEqual([]);
  });
  it("detects missing, wrong ip and wrong port", () => {
    const rows = diffDns(
      [srv({ serverId: "1", subdomain: "one" }), srv({ serverId: "2", subdomain: "two", port: 25601 }), srv({ serverId: "3", subdomain: "three" })],
      [a("two", "9.9.9.9"), s("two", 25999)],
      D,
    );
    const kinds = rows.map((r) => `${r.serverId}:${r.kind}`).sort();
    expect(kinds).toEqual(["1:missing_a", "1:missing_srv", "2:wrong_ip", "2:wrong_port", "3:missing_a", "3:missing_srv"]);
    expect(serversToRepair(rows).sort()).toEqual(["1", "2", "3"]);
  });
  it("flags stale stored ids", () => {
    const rows = diffDns([srv({ serverId: "1", subdomain: "one", dnsARecordId: "old" })], [a("one", "1.2.3.4"), s("one", 25600)], D);
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("stale_id");
  });
  it("finds orphans only among panel-tagged records", () => {
    const foreign: CfRecord = { id: "x", type: "A", name: `www.${D}`, content: "5.5.5.5", comment: "someone else" };
    const rows = diffDns([], [a("gone", "1.1.1.1"), s("gone", 25600), foreign], D);
    expect(rows.map((r) => r.kind)).toEqual(["orphan", "orphan"]);
    expect(orphanIds(rows).sort()).toEqual(["a-gone", "s-gone"]);
    expect(serversToRepair(rows)).toEqual([]);
  });
  it("flags servers that have no ip or port yet", () => {
    expect(diffDns([srv({ serverId: "1", subdomain: "one", ip: null })], [], D)[0].kind).toBe("no_target");
  });
  it("is case-insensitive on record names", () => {
    const rec = { ...a("one", "1.2.3.4"), name: `ONE.${D.toUpperCase()}` };
    const rows = diffDns([srv({ serverId: "1", subdomain: "one" })], [rec, s("one", 25600)], D);
    expect(rows).toEqual([]);
  });
});

describe("dns toast", () => {
  it("maps statuses to messages", () => {
    expect(dnsToast("ACTIVE", "Port")).toBe("VPS IP & Cloudflare DNS synced");
    expect(dnsToast("DISABLED", "Port")).toBe("Port changed — DNS automation is off");
    expect(dnsToast("ERROR", "Subdomain", "boom")).toBe("Subdomain changed, but DNS update failed: boom");
  });
});

describe("stalePendingDnsIds", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  const at = (msAgo: number) => new Date(now - msAgo);
  it("retries only PENDING servers older than the stale threshold", () => {
    const rows = [
      { id: "fresh", dnsStatus: "PENDING", updatedAt: at(60_000) },
      { id: "stale", dnsStatus: "PENDING", updatedAt: at(DNS_PENDING_STALE_MS + 1) },
      { id: "edge", dnsStatus: "PENDING", updatedAt: at(DNS_PENDING_STALE_MS) },
      { id: "active", dnsStatus: "ACTIVE", updatedAt: at(DNS_PENDING_STALE_MS * 10) },
      { id: "none", dnsStatus: null, updatedAt: at(DNS_PENDING_STALE_MS * 10) },
    ];
    expect(stalePendingDnsIds(rows, now)).toEqual(["stale"]);
  });
});

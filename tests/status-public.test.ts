import { describe, expect, it, vi } from "vitest";
import { buildStatusPayload, createTtlCache, isPubliclyListed, publicState, sanitizeMotd, type StatusRow } from "@/lib/status-public";

const row = (o: Partial<StatusRow> = {}): StatusRow => ({
  name: "Alpha", software: "PAPER", bedrockEnabled: false, version: "1.21.11", status: "RUNNING", subdomain: "alpha", edition: "JAVA", bedrockPort: 19160, maxPlayers: 20, showOnStatus: true, ...o,
});
const live = { online: true, players: 3, max: 20, motd: "Hello §aWorld" };

describe("status payload privacy", () => {
  it("hides servers that did not opt in", () => {
    expect(buildStatusPayload([row({ showOnStatus: false })], () => live, "play.test").servers).toEqual([]);
  });

  it("hides suspended, terminated, archived and subdomain-less servers", () => {
    const rows = [row({ status: "SUSPENDED" }), row({ status: "TERMINATED" }), row({ status: "ARCHIVED" }), row({ subdomain: null }), row({ subdomain: "  " })];
    expect(buildStatusPayload(rows, () => live, "play.test").servers).toEqual([]);
    expect(isPubliclyListed(row())).toBe(true);
  });

  it("never exposes ids, ips, nodes, owners or provisioners", () => {
    const dirty = { ...row(), id: "srv_secret", ownerId: "u_secret", numericIp: "10.1.2.3", nodeId: "n1", provisioner: "DOCKER", port: 25601, owner: { email: "o@x.test" } } as unknown as StatusRow;
    const json = JSON.stringify(buildStatusPayload([dirty], () => live, "play.test"));
    expect(json).not.toMatch(/srv_secret|u_secret|10\.1\.2\.3|n1|DOCKER|25601|o@x\.test|ownerId|provisioner/);
    expect(Object.keys(buildStatusPayload([row()], () => live, "play.test").servers[0]).sort()).toEqual(["address", "bedrockPort", "maxPlayers", "motd", "name", "players", "software", "state", "version"]);
  });

  it("builds the address from the subdomain and domain suffix, sanitises the MOTD", () => {
    const [s] = buildStatusPayload([row()], () => live, "Play.Test").servers;
    expect(s).toMatchObject({ address: "alpha.play.test", state: "online", players: 3, maxPlayers: 20, motd: "Hello World", bedrockPort: null });
  });

  it("reports offline and starting states without player data", () => {
    const offline = buildStatusPayload([row()], () => ({ online: false, players: 0, max: 0, motd: "" }), "p.test").servers[0];
    expect(offline).toMatchObject({ state: "offline", players: 0, motd: "", maxPlayers: 20 });
    expect(buildStatusPayload([row({ status: "INSTALLING" })], () => live, "p.test").servers[0]).toMatchObject({ state: "starting", players: 0 });
    expect(publicState("STOPPED", live)).toBe("offline");
  });

  it("Bedrock servers show a port note and are online without a TCP ping", () => {
    const [b] = buildStatusPayload([row({ edition: "BEDROCK", software: "BEDROCK" })], () => { throw new Error("must not ping"); }, "p.test").servers;
    expect(b).toMatchObject({ state: "online", bedrockPort: 19160 });
    expect(buildStatusPayload([row({ bedrockEnabled: true })], () => live, "p.test").servers[0].bedrockPort).toBe(19160);
  });

  it("caps and cleans the MOTD", () => {
    expect(sanitizeMotd("a".repeat(500))).toHaveLength(120);
    expect(sanitizeMotd("<b>hi</b>\n\u0000x")).toBe("bhi/b x");
    expect(sanitizeMotd(42)).toBe("");
  });
});

describe("createTtlCache", () => {
  it("serves from cache within the TTL and reloads after it", async () => {
    let t = 0;
    const load = vi.fn(async () => ++t);
    let clock = 0;
    const c = createTtlCache<number>(20_000, () => clock);
    expect(await c.get(load)).toBe(1);
    clock = 19_999;
    expect(await c.get(load)).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
    clock = 20_000;
    expect(await c.get(load)).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("is single flight: concurrent callers share one load", async () => {
    const c = createTtlCache<string>(1000, () => 0);
    let release!: (v: string) => void;
    const load = vi.fn(() => new Promise<string>((r) => { release = r; }));
    const a = c.get(load);
    const b = c.get(load);
    release("x");
    expect(await Promise.all([a, b])).toEqual(["x", "x"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures", async () => {
    const c = createTtlCache<number>(1000, () => 0);
    await expect(c.get(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await c.get(async () => 7)).toBe(7);
  });
});

import { describe, expect, it } from "vitest";
import { planLabel, splitCraftyFleet, type SiteServerRow } from "@/lib/crafty-fleet";
import { portPoolConfig } from "@/lib/ports";
import type { CraftyServer } from "@/lib/crafty-parse";

const pool = portPoolConfig({});
const cs = (id: string, port: number | null): CraftyServer => ({ id, name: id, type: "minecraft-java", version: "1", running: true, crashed: false, cpuPercent: 0, memMb: 0, memPercent: 0, players: 0, maxPlayers: 0, playerNames: [], port, worldSize: null, startedAt: null, executionCommand: null });
const row = (o: Partial<SiteServerRow>): SiteServerRow => ({ id: "w1", name: "Site", craftyId: null, port: null, monthlyPrice: 3000, ramGb: 6, expiresAt: null, staffOnly: false, ownerName: null, ownerEmail: "a@b.c", ...o });

describe("crafty fleet split", () => {
  it("separates customer pool servers from owner servers", () => {
    const out = splitCraftyFleet([cs("v", 25565), cs("c1", 25600), cs("c2", 25650), cs("l", 19135)], [row({ craftyId: "c1" }), row({ id: "w2", port: 25650 })], pool);
    expect(out.customer.map((c) => c.crafty.id)).toEqual(["c1", "c2"]);
    expect(out.customer[0].site?.id).toBe("w1");
    expect(out.customer[1].site?.id).toBe("w2");
    expect(out.owner.map((o) => o.id)).toEqual(["v", "l"]);
  });
  it("keeps unmatched customer-port servers visible without a site row", () => {
    const out = splitCraftyFleet([cs("x", 25610)], [], pool);
    expect(out.customer).toEqual([{ crafty: expect.objectContaining({ id: "x" }), site: null }]);
  });
  it("puts a linked staff-only server outside the pool on the owner tab", () => {
    const out = splitCraftyFleet([cs("s", 25570)], [row({ craftyId: "s", staffOnly: true })], pool);
    expect(out.owner).toHaveLength(1);
  });
  it("formats the plan label", () => {
    expect(planLabel(6, 3000, "QAR")).toBe("6 GB • 30 QAR/mo");
    expect(planLabel(2, 0, "QAR")).toBe("2 GB • not billed");
  });
});

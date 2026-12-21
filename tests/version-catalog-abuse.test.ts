import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const h = vi.hoisted(() => ({ rows: new Map<string, { key: string; payloadJson: unknown; fetchedAt: Date; source: string; stale: boolean }>() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    versionManifestCache: {
      findUnique: async ({ where }: { where: { key: string } }) => h.rows.get(where.key) ?? null,
      upsert: async ({ where, create }: { where: { key: string }; create: { key: string; payloadJson: unknown; fetchedAt: Date; source: string; stale: boolean } }) => { h.rows.set(where.key, create); },
      update: async ({ where, data }: { where: { key: string }; data: { stale: boolean } }) => { const r = h.rows.get(where.key); if (r) r.stale = data.stale; },
    },
  },
}));

import { getBuilds, getCatalog } from "@/lib/version-catalog";
import { MAX_ATTEMPT_KEYS, REFRESH_COOLDOWN_MS, recordAttempt, resolveCached, type CacheIo } from "@/lib/version-catalog-core";

const fx = (n: string) => fs.readFileSync(path.join(__dirname, "fixtures/version-catalog", n), "utf8");
let urls: string[];

beforeEach(() => {
  h.rows.clear();
  urls = [];
  vi.stubGlobal("fetch", async (u: string) => {
    urls.push(String(u));
    const body = String(u).endsWith("/builds") ? fx("fill-builds.json") : fx("fill-projects.json");
    return new Response(body, { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("catalog abuse guards", () => {
  it("an unknown version makes no upstream call and returns []", async () => {
    await getCatalog("PAPER"); // warm: one projects fetch
    urls.length = 0;
    for (let i = 0; i < 20; i++) expect(await getBuilds("PAPER", `x${i}`)).toEqual([]);
    expect(urls).toEqual([]);
    expect([...h.rows.keys()].some((k) => k.startsWith("builds:"))).toBe(false);
  });

  it("a listed version still fetches its builds", async () => {
    // separate software from the test above: the per-key attempt cooldown is module-level
    const b = await getBuilds("VELOCITY", "3.5.1");
    expect(b[0].id).toBe("133");
    expect(urls.filter((u) => u.endsWith("/builds"))).toHaveLength(1);
  });

  it("the attempt map stays bounded and prunes expired entries", () => {
    const m = new Map<string, number>();
    for (let i = 0; i < MAX_ATTEMPT_KEYS * 3; i++) recordAttempt(m, `k${i}`, 1_000 + i);
    expect(m.size).toBeLessThanOrEqual(MAX_ATTEMPT_KEYS);
    expect(m.has(`k${MAX_ATTEMPT_KEYS * 3 - 1}`)).toBe(true);
    const old = new Map<string, number>(Array.from({ length: MAX_ATTEMPT_KEYS }, (_, i) => [`o${i}`, 0] as [string, number]));
    recordAttempt(old, "fresh", REFRESH_COOLDOWN_MS + 1);
    expect(old.size).toBe(1);
  });

  it("forced refresh is cooled down globally even with no cache row", async () => {
    const io: CacheIo<string[]> = { read: async () => null, write: async () => undefined, markStale: async () => undefined };
    const attempts = new Map<string, number>();
    let calls = 0;
    const base = { key: "k", source: "s", io, fallback: () => ["static"], force: true, lastAttempt: attempts, fetchLive: async () => { calls++; throw new Error("down"); } };
    const t = new Date("2026-12-21T12:00:00Z");
    await resolveCached({ ...base, now: t });
    const r = await resolveCached({ ...base, now: new Date(t.getTime() + 1000) }); // "another user"
    expect(calls).toBe(1);
    expect(r.state).toBe("static");
    await resolveCached({ ...base, now: new Date(t.getTime() + REFRESH_COOLDOWN_MS + 1) });
    expect(calls).toBe(2);
  });
});

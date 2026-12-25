/**
 * Pure parsing / ordering / cache-policy logic for the version catalog. No fs, network or database access, so it is
 * unit-tested against recorded fixtures in tests/fixtures/version-catalog (trimmed real responses).
 */
import type { Software } from "@prisma/client";
import { recommendedJava } from "./java";
import { BEDROCK_VERSIONS, BUNGEECORD_VERSIONS, versionsFor } from "./minecraft";

export type Channel = "stable" | "snapshot" | "old";
export type CatalogVersion = { id: string; channel: Channel; releaseTime?: string; /** Mojang package JSON (Vanilla only, server-side use) */ pkg?: string };
export type CatalogBuild = { id: string; channel: "stable" | "beta" | "alpha"; time?: string };
export type CatalogState = "live" | "cache" | "static";
export type VersionCatalog = {
  software: Software;
  versions: CatalogVersion[];
  /** newest stable version id (the default selection) */
  defaultVersion: string | null;
  state: CatalogState;
  fetchedAt: string | null;
  /** Customer-facing explanation when the list is not live, e.g. "Showing the list cached 3 min ago, upstream unreachable." */
  note: string | null;
};

export const CATALOG_TTL_MS = 60 * 60 * 1000;
/** Minimum gap between two forced upstream refreshes of one key (abuse guard, on top of the per-user rate limit). */
export const REFRESH_COOLDOWN_MS = 30 * 1000;

/* ───────────── version ordering ───────────── */

function numericParts(id: string): number[] | null {
  const m = /^(\d+(?:\.\d+)*)/.exec(id);
  return m ? m[1].split(".").map(Number) : null;
}

/** Newest first. Release-like ids sort numerically (pre-releases just below their release); weekly snapshots by year/week; legacy ids last. */
export function compareVersionIds(a: string, b: string): number {
  const wa = /^(\d{2})w(\d{2})([a-z])$/.exec(a);
  const wb = /^(\d{2})w(\d{2})([a-z])$/.exec(b);
  if (wa && wb) return Number(wb[1]) - Number(wa[1]) || Number(wb[2]) - Number(wa[2]) || wb[3].localeCompare(wa[3]);
  const na = numericParts(a);
  const nb = numericParts(b);
  if (na && nb) {
    for (let i = 0; i < Math.max(na.length, nb.length); i++) {
      const d = (nb[i] ?? 0) - (na[i] ?? 0);
      if (d !== 0) return d;
    }
    const pa = /[-\s]/.test(a);
    const pb = /[-\s]/.test(b);
    if (pa !== pb) return pa ? 1 : -1; // release above its own pre-releases
    return b.localeCompare(a, undefined, { numeric: true });
  }
  if (na) return -1;
  if (nb) return 1;
  return 0;
}

export function sortNewestFirst<T extends { id: string }>(list: T[]): T[] {
  return [...list].sort((x, y) => compareVersionIds(x.id, y.id));
}

const PRE = /(-|\s)(rc|pre|snapshot|alpha|beta)/i;

/* ───────────── parsers (one per upstream) ───────────── */

export function parseMojangManifest(json: unknown): CatalogVersion[] {
  const arr = (json as { versions?: { id?: unknown; type?: unknown; releaseTime?: unknown; url?: unknown }[] } | null)?.versions;
  if (!Array.isArray(arr)) throw new Error("Mojang manifest: no versions array");
  const out: CatalogVersion[] = [];
  for (const v of arr) {
    if (typeof v.id !== "string" || typeof v.type !== "string") continue;
    const channel: Channel | null = v.type === "release" ? "stable" : v.type === "snapshot" ? "snapshot" : v.type === "old_beta" || v.type === "old_alpha" ? "old" : null;
    if (!channel) continue;
    out.push({ id: v.id, channel, ...(typeof v.releaseTime === "string" ? { releaseTime: v.releaseTime } : {}), ...(typeof v.url === "string" ? { pkg: v.url } : {}) });
  }
  if (!out.length) throw new Error("Mojang manifest: empty");
  return out; // already newest first upstream
}

/** PaperMC fill v3 `GET /v3/projects`: { projects: [{ project: { id }, versions: { "<group>": ["<version>", ...] } }] } */
export function parseFillProject(json: unknown, projectId: string): CatalogVersion[] {
  const projects = (json as { projects?: { project?: { id?: string }; versions?: Record<string, unknown> }[] } | null)?.projects;
  const p = Array.isArray(projects) ? projects.find((x) => x.project?.id === projectId) : undefined;
  if (!p?.versions) throw new Error(`fill: project ${projectId} not found`);
  const ids = new Set<string>();
  for (const list of Object.values(p.versions)) if (Array.isArray(list)) for (const v of list) if (typeof v === "string") ids.add(v);
  if (!ids.size) throw new Error(`fill: project ${projectId} has no versions`);
  return sortNewestFirst([...ids].map((id) => ({ id, channel: (PRE.test(id) ? "snapshot" : "stable") as Channel })));
}

/** fill v3 `GET /v3/projects/<p>/versions/<v>/builds`: [{ id, time, channel: STABLE|BETA|ALPHA, downloads }] newest first. */
export function parseFillBuilds(json: unknown): CatalogBuild[] {
  if (!Array.isArray(json)) throw new Error("fill: builds is not a list");
  const out: CatalogBuild[] = [];
  for (const b of json as { id?: unknown; time?: unknown; channel?: unknown }[]) {
    if (typeof b.id !== "number" && typeof b.id !== "string") continue;
    const ch = String(b.channel ?? "").toLowerCase();
    out.push({ id: String(b.id), channel: ch === "stable" ? "stable" : ch === "alpha" ? "alpha" : "beta", ...(typeof b.time === "string" ? { time: b.time } : {}) });
  }
  return out;
}

/** Purpur `GET /v2/purpur`: { versions: ["1.14.1", ...] } (oldest first). */
export function parsePurpur(json: unknown): CatalogVersion[] {
  const v = (json as { versions?: unknown } | null)?.versions;
  if (!Array.isArray(v) || !v.length) throw new Error("Purpur: no versions");
  return sortNewestFirst(v.filter((x): x is string => typeof x === "string").map((id) => ({ id, channel: "stable" as Channel })));
}

/** Purpur `GET /v2/purpur/<v>`: { builds: { latest, all: ["2536", ...] } }. */
export function parsePurpurBuilds(json: unknown): CatalogBuild[] {
  const all = (json as { builds?: { all?: unknown } } | null)?.builds?.all;
  if (!Array.isArray(all)) throw new Error("Purpur: no builds");
  return all.filter((x): x is string => typeof x === "string").reverse().map((id) => ({ id, channel: "stable" as const }));
}

/** Fabric Meta `GET /v2/versions/game`: [{ version, stable }]. */
export function parseFabricGame(json: unknown): CatalogVersion[] {
  if (!Array.isArray(json)) throw new Error("Fabric: not a list");
  const out = (json as { version?: unknown; stable?: unknown }[])
    .filter((v) => typeof v.version === "string")
    .map((v) => ({ id: v.version as string, channel: (v.stable === true ? "stable" : "snapshot") as Channel }));
  if (!out.length) throw new Error("Fabric: empty");
  return sortNewestFirst(out);
}

/** Forge `promotions_slim.json`: { promos: { "1.21.11-latest": "61.2.6", "1.21.11-recommended": "..." } } -> Minecraft versions that have Forge. */
export function parseForgePromos(json: unknown): CatalogVersion[] {
  const promos = (json as { promos?: Record<string, unknown> } | null)?.promos;
  if (!promos) throw new Error("Forge: no promos");
  const mc = new Set<string>();
  for (const k of Object.keys(promos)) {
    const m = /^(.+)-(latest|recommended)$/.exec(k);
    if (m) mc.add(m[1]);
  }
  if (!mc.size) throw new Error("Forge: empty");
  return sortNewestFirst([...mc].map((id) => ({ id, channel: (PRE.test(id) ? "snapshot" : "stable") as Channel })));
}

/** NeoForge version -> Minecraft version (21.1.3 -> 1.21.1, 21.0.5 -> 1.21, 26.4.1.2-beta -> 26.4.1, 47.1.106 -> 1.20.1). null = unmappable. */
export function neoForgeMcVersion(v: string): string | null {
  const parts = v.replace(/-.*$/, "").split(".").map(Number);
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return null;
  const [a, b, c] = parts;
  if (a === 47) return "1.20.1";
  if (a >= 26) return c ? `${a}.${b}.${c}` : `${a}.${b}`;
  if (a >= 20) return b ? `1.${a}.${b}` : `1.${a}`;
  return null;
}

/** NeoForge maven `versions` list. An MC version is "stable" when at least one non-beta NeoForge build exists for it. */
export function parseNeoForge(json: unknown): CatalogVersion[] {
  const v = (json as { versions?: unknown } | null)?.versions;
  if (!Array.isArray(v)) throw new Error("NeoForge: no versions");
  const stable = new Map<string, boolean>();
  for (const x of v) {
    if (typeof x !== "string") continue;
    const mc = neoForgeMcVersion(x);
    if (!mc) continue;
    stable.set(mc, (stable.get(mc) ?? false) || !/-(beta|alpha|rc)/i.test(x));
  }
  if (!stable.size) throw new Error("NeoForge: empty");
  return sortNewestFirst([...stable].map(([id, ok]) => ({ id, channel: (ok ? "stable" : "snapshot") as Channel })));
}

/** Velocity versions come from fill; `-SNAPSHOT` ids are development lines, plain ids are releases. */
export function parseVelocity(json: unknown): CatalogVersion[] {
  return parseFillProject(json, "velocity").map((v) => ({ ...v, channel: /-SNAPSHOT/i.test(v.id) ? ("snapshot" as Channel) : v.channel }));
}

/* ───────────── static fallback ───────────── */

export function staticVersions(software: Software): CatalogVersion[] {
  if (software === "BEDROCK") return BEDROCK_VERSIONS.map((id) => ({ id, channel: "stable" as Channel }));
  if (software === "BUNGEECORD") return BUNGEECORD_VERSIONS.map((id) => ({ id, channel: "stable" as Channel }));
  return versionsFor(software).map((id) => ({ id, channel: "stable" as Channel }));
}

/* ───────────── selection helpers (shared by the wizard, the panel switcher and the server-side check) ───────────── */

export type VersionFilter = { query?: string; includeOlder?: boolean; includeSnapshots?: boolean };

/** Default is stable only. "Older versions" = Mojang old_beta / old_alpha; "Snapshots / experimental" = snapshots, pre-releases, betas. */
export function filterVersions(list: CatalogVersion[], f: VersionFilter = {}): CatalogVersion[] {
  const q = (f.query ?? "").trim().toLowerCase();
  return list.filter((v) => {
    if (v.channel === "snapshot" && !f.includeSnapshots) return false;
    if (v.channel === "old" && !f.includeOlder) return false;
    return !q || v.id.toLowerCase().includes(q);
  });
}

export function defaultVersionOf(list: CatalogVersion[]): string | null {
  return list.find((v) => v.channel === "stable")?.id ?? list[0]?.id ?? null;
}

export function catalogIncludes(c: Pick<VersionCatalog, "versions" | "state">, version: string): boolean {
  return c.versions.some((v) => v.id === version);
}

/* ───────────── cache policy ───────────── */

export type CacheRow<T> = { payload: T; fetchedAt: Date; stale: boolean };
export type CacheIo<T> = {
  read(key: string): Promise<CacheRow<T> | null>;
  write(key: string, payload: T, source: string, at: Date): Promise<void>;
  markStale(key: string): Promise<void>;
};
export type Resolved<T> = { data: T; state: CatalogState; fetchedAt: Date | null; note: string | null };

export function ageLabel(from: Date, now: Date): string {
  const min = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

export function cachedNote(fetchedAt: Date, now: Date): string {
  return `Showing the list cached ${ageLabel(fetchedAt, now)}: the upstream version list is unreachable right now.`;
}
export const STATIC_NOTE = "The live version list is unavailable, showing the built-in list. Newer releases may be missing.";

export const MAX_ATTEMPT_KEYS = 500;

/** Records an upstream attempt; drops entries past the cooldown and caps the map (oldest first) so it can never grow without bound. */
export function recordAttempt(map: Map<string, number>, key: string, at: number): void {
  map.delete(key);
  if (map.size >= MAX_ATTEMPT_KEYS) {
    for (const [k, t] of map) if (at - t >= REFRESH_COOLDOWN_MS) map.delete(k);
    for (const k of map.keys()) {
      if (map.size < MAX_ATTEMPT_KEYS) break;
      map.delete(k);
    }
  }
  map.set(key, at);
}

/**
 * Stale-while-revalidate with graceful degradation:
 *  - fresh row (< ttl)              -> serve it, no network
 *  - expired row                    -> serve it immediately, refresh in the background (`schedule`); a failed refresh marks it stale
 *  - no row                         -> fetch now; on failure the built-in static list
 *  - `force` (the Refresh button)   -> fetch now; on failure the last cache (labelled), else static
 * `lastAttempt` makes forced refreshes and background retries respect REFRESH_COOLDOWN_MS.
 */
export async function resolveCached<T>(opts: {
  key: string;
  source: string;
  io: CacheIo<T>;
  fetchLive: () => Promise<T>;
  fallback: () => T;
  now?: Date;
  force?: boolean;
  ttlMs?: number;
  lastAttempt?: Map<string, number>;
  schedule?: (p: Promise<unknown>) => void;
}): Promise<Resolved<T>> {
  const now = opts.now ?? new Date();
  const ttl = opts.ttlMs ?? CATALOG_TTL_MS;
  const attempts = opts.lastAttempt ?? new Map<string, number>();
  const row = await opts.io.read(opts.key).catch(() => null);
  const age = row ? now.getTime() - row.fetchedAt.getTime() : Infinity;
  const coolingDown = () => now.getTime() - (attempts.get(opts.key) ?? 0) < REFRESH_COOLDOWN_MS;

  const attempt = async (): Promise<T | null> => {
    recordAttempt(attempts, opts.key, now.getTime());
    try {
      const data = await opts.fetchLive();
      await opts.io.write(opts.key, data, opts.source, now).catch(() => undefined);
      return data;
    } catch {
      if (row) await opts.io.markStale(opts.key).catch(() => undefined);
      return null;
    }
  };
  const fromRow = (r: CacheRow<T>): Resolved<T> => ({ data: r.payload, state: "cache", fetchedAt: r.fetchedAt, note: r.stale ? cachedNote(r.fetchedAt, now) : null });

  if (row && age < ttl && !row.stale && !opts.force) return fromRow(row);

  // global per-key cooldown (not per user): a forced refresh never reaches upstream twice within the cooldown, with or without a cache row
  if (opts.force && coolingDown()) return row ? fromRow(row) : { data: opts.fallback(), state: "static", fetchedAt: null, note: STATIC_NOTE };
  if (row && !opts.force) {
    // expired or flagged stale: answer from the cache now, refresh behind the scenes (at most once per cooldown)
    if (!coolingDown() && opts.schedule) opts.schedule(attempt());
    return fromRow(row);
  }
  if (!row && !opts.force && coolingDown()) return { data: opts.fallback(), state: "static", fetchedAt: null, note: STATIC_NOTE };

  const data = await attempt();
  if (data !== null) return { data, state: "live", fetchedAt: now, note: null };
  if (row) return { data: row.payload, state: "cache", fetchedAt: row.fetchedAt, note: cachedNote(row.fetchedAt, now) };
  return { data: opts.fallback(), state: "static", fetchedAt: null, note: STATIC_NOTE };
}

/* ───────────── version switching ───────────── */

/** `code` + `vars` (only when there is a message) let the panel show the same warning in another language (keys panel.tools.ver.change.<code>). */
export type VersionChange = { kind: "same" | "upgrade" | "downgrade"; major: boolean; message: string | null; code?: "proxy" | "down" | "major"; vars?: Record<string, string | number> };

function majorKey(id: string): string | null {
  const n = numericParts(id);
  return n ? n.slice(0, 2).join(".") : null;
}

/** Plain-English risk of moving a server between two versions. Worlds are never deleted by a switch; downgrades can corrupt them. */
export function describeVersionChange(from: string, to: string, software?: string): VersionChange {
  if (from === to) return { kind: "same", major: false, message: null };
  // compareVersionIds sorts newest first, so a positive result means `to` is older than `from`
  const older = compareVersionIds(to, from) > 0;
  const major = (majorKey(from) ?? from) !== (majorKey(to) ?? to);
  if (software === "VELOCITY" || software === "BUNGEECORD") {
    // proxies hold no worlds: the change is a different proxy build (and possibly Java) on the next start
    const name = software === "VELOCITY" ? "Velocity" : "BungeeCord";
    const java = recommendedJava(to, software);
    return {
      kind: older ? "downgrade" : "upgrade",
      major,
      message: `The proxy starts ${name} ${to} the next time it starts or restarts, on Java ${java} or newer (the Java is raised automatically when the version needs it). Your config files are kept and your backend servers are not affected.`,
      code: "proxy",
      vars: { name, to, java },
    };
  }
  if (older) return { kind: "downgrade", major, message: `Going back from ${from} to ${to} can corrupt worlds that were already saved by a newer version. Take a backup first. Your worlds and files are not deleted.`, code: "down", vars: { from, to } };
  return { kind: "upgrade", major, ...(major ? { code: "major" as const, vars: { from, to } } : {}), message: major ? `${from} to ${to} is a major version change. Worlds are upgraded in place and cannot go back to the older version. Plugins and mods may need updating. Take a backup first. Your worlds and files are not deleted.` : null };
}

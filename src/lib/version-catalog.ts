import "server-only";
import type { Software } from "@prisma/client";
import { prisma } from "./prisma";
import { BEDROCK_VERSIONS, isProxy, versionsFor } from "./minecraft";
import {
  CATALOG_TTL_MS,
  catalogIncludes,
  defaultVersionOf,
  parseFabricGame,
  parseFillBuilds,
  parseFillProject,
  parseForgePromos,
  parseMojangManifest,
  parseNeoForge,
  parsePurpur,
  parsePurpurBuilds,
  parseVelocity,
  resolveCached,
  staticVersions,
  type CacheIo,
  type CatalogBuild,
  type CatalogVersion,
  type Resolved,
  type VersionCatalog,
} from "./version-catalog-core";

/**
 * Live upstream version manifests, cached in VersionManifestCache.
 * Verified endpoints (see tests/fixtures/version-catalog for recorded responses):
 *   Mojang   https://piston-meta.mojang.com/mc/game/version_manifest_v2.json
 *   PaperMC  https://fill.papermc.io/v3/projects (+ /<p>/versions/<v>/builds); api.papermc.io/v2 answers 410 Gone
 *   Purpur   https://api.purpurmc.org/v2/purpur (+ /<version>)
 *   Fabric   https://meta.fabricmc.net/v2/versions/game
 *   Forge    https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json
 *   NeoForge https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge
 * BungeeCord: no catalog. The image downloads the newest build from ci.md-5.net (the jar URL 301-redirects to hub.spigotmc.org
 * and the image's HTTP client follows redirects), so BungeeCord uses the built-in list ("latest").
 * Velocity: the picked id is sent to the image as VELOCITY_VERSION (see normalizeVelocityVersion); ids must be published Fill ids.
 */
const FETCH_TIMEOUT_MS = 10_000;

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { accept: "application/json", "user-agent": "mc-hosting-panel" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const MOJANG = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const FILL = "https://fill.papermc.io/v3/projects";
const PURPUR = "https://api.purpurmc.org/v2/purpur";
const FABRIC = "https://meta.fabricmc.net/v2/versions/game";
const FORGE = "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
const NEOFORGE = "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";

const SOURCES: Partial<Record<Software, { key: string; fetch: () => Promise<CatalogVersion[]> }>> = {
  VANILLA: { key: "mojang", fetch: async () => parseMojangManifest(await getJson(MOJANG)) },
  PAPER: { key: "fill:paper", fetch: async () => parseFillProject(await getJson(FILL), "paper") },
  VELOCITY: { key: "fill:velocity", fetch: async () => parseVelocity(await getJson(FILL)) },
  PURPUR: { key: "purpur", fetch: async () => parsePurpur(await getJson(PURPUR)) },
  FABRIC: { key: "fabric", fetch: async () => parseFabricGame(await getJson(FABRIC)) },
  FORGE: { key: "forge", fetch: async () => parseForgePromos(await getJson(FORGE)) },
  NEOFORGE: { key: "neoforge", fetch: async () => parseNeoForge(await getJson(NEOFORGE)) },
};

const lastAttempt = new Map<string, number>();

function dbIo<T>(): CacheIo<T> {
  return {
    async read(key) {
      const row = await prisma.versionManifestCache.findUnique({ where: { key } });
      return row ? { payload: row.payloadJson as unknown as T, fetchedAt: row.fetchedAt, stale: row.stale } : null;
    },
    async write(key, payload, source, at) {
      const data = { payloadJson: payload as never, fetchedAt: at, source, stale: false };
      await prisma.versionManifestCache.upsert({ where: { key }, create: { key, ...data }, update: data });
    },
    async markStale(key) {
      await prisma.versionManifestCache.update({ where: { key }, data: { stale: true } });
    },
  };
}

/** Fire-and-forget background refresh; errors are already swallowed inside resolveCached. */
const background = (p: Promise<unknown>) => void p.catch(() => undefined);

async function loadVersions(software: Software, force?: boolean): Promise<Resolved<CatalogVersion[]>> {
  const src = SOURCES[software];
  const fallback = () => staticVersions(software);
  if (!src) return { data: fallback(), state: "static", fetchedAt: null, note: null };
  return resolveCached<CatalogVersion[]>({
    key: `versions:${src.key}`,
    source: src.key,
    io: dbIo<CatalogVersion[]>(),
    fetchLive: src.fetch,
    fallback,
    force,
    ttlMs: CATALOG_TTL_MS,
    lastAttempt,
    schedule: background,
  });
}

/** The version list for one software. Never throws: degrades to the last cache, then to the built-in list. */
export async function getCatalog(software: Software, opts: { force?: boolean } = {}): Promise<VersionCatalog> {
  const r = await loadVersions(software, opts.force);
  // Mojang package URLs are server-side only
  const versions = r.data.map(({ pkg: _pkg, ...v }) => v);
  return { software, versions, defaultVersion: defaultVersionOf(versions), state: r.state, fetchedAt: r.fetchedAt?.toISOString() ?? null, note: r.note };
}

export async function isVersionListed(software: Software, version: string): Promise<boolean> {
  return (await loadVersions(software)).data.some((v) => v.id === version);
}

/** Builds of one version (Paper, Velocity via fill; Purpur). Empty list = the software has no build picker or upstream is unreachable. */
export async function getBuilds(software: Software, version: string): Promise<CatalogBuild[]> {
  if (!/^[\w.+-]{1,40}$/.test(version)) return [];
  // Only versions the catalog itself lists get an upstream call: junk input costs nothing and adds no cache or attempt keys.
  if (!(await isVersionListed(software, version))) return [];
  let url: string;
  let parse: (j: unknown) => CatalogBuild[];
  if (software === "PAPER" || software === "VELOCITY") {
    url = `${FILL}/${software === "PAPER" ? "paper" : "velocity"}/versions/${encodeURIComponent(version)}/builds`;
    parse = parseFillBuilds;
  } else if (software === "PURPUR") {
    url = `${PURPUR}/${encodeURIComponent(version)}`;
    parse = parsePurpurBuilds;
  } else return [];
  const r = await resolveCached<CatalogBuild[]>({
    key: `builds:${software}:${version}`,
    source: "builds",
    io: dbIo<CatalogBuild[]>(),
    fetchLive: async () => parse(await getJson(url)),
    fallback: () => [],
    lastAttempt,
    schedule: background,
  });
  return r.data;
}

/** Mojang's own Java requirement for a Vanilla-line version (package JSON javaVersion.majorVersion). null = unknown. */
export async function getOfficialJava(version: string): Promise<number | null> {
  if (!/^[\w.+ -]{1,40}$/.test(version)) return null;
  try {
    const entry = (await loadVersions("VANILLA")).data.find((v) => v.id === version);
    if (!entry?.pkg || !/^https:\/\/piston-meta\.mojang\.com\//.test(entry.pkg)) return null;
    const r = await resolveCached<{ major: number | null }>({
      key: `mojang-java:${version}`,
      source: "mojang-package",
      io: dbIo<{ major: number | null }>(),
      fetchLive: async () => {
        const j = (await getJson(entry.pkg!)) as { javaVersion?: { majorVersion?: unknown } };
        const major = typeof j.javaVersion?.majorVersion === "number" ? j.javaVersion.majorVersion : null;
        return { major };
      },
      fallback: () => ({ major: null }),
      ttlMs: 30 * 24 * 60 * 60 * 1000,
      lastAttempt,
      schedule: background,
    });
    return r.data.major;
  } catch {
    return null;
  }
}

/**
 * Server-side version check used by order / switcher actions. A version the live (or cached) catalog lists is valid; when the
 * catalog is completely unavailable the permissive built-in list decides instead of blocking the customer.
 */
export async function isVersionAllowed(software: Software, version: string): Promise<boolean> {
  if (software === "BEDROCK") return BEDROCK_VERSIONS.includes(version);
  if (isProxy(software) && version === "latest") return true;
  const catalog = await getCatalog(software);
  if (catalogIncludes(catalog, version)) return true;
  if (catalog.state === "static") return versionsFor(software).includes(version);
  return false;
}

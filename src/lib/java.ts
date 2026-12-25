/** Java runtime selection for Minecraft servers. */

export const JAVA_VERSIONS = [25, 21, 17, 8] as const;
export type JavaVersion = (typeof JAVA_VERSIONS)[number];

/**
 * Minimum Java per Minecraft line, matching Mojang's own `javaVersion.majorVersion` in each version's package JSON
 * (verified live: 1.12.2 / 1.16.5 -> 8, 1.17.1 -> 16, 1.20.4 -> 17, 1.21.11 -> 21, 26.4.1 -> 25).
 * The itzg images only ship java8 / java17 / java21 / java25 tags, so Java 16 (1.17.x) runs on the java17 tag.
 */
type McKind = { kind: "release"; nums: number[] } | { kind: "weekly"; yy: number; ww: number } | { kind: "legacy" } | { kind: "unknown" };

function classifyMc(v: string): McKind {
  const weekly = /^(\d{2})w(\d{2})[a-z]$/.exec(v);
  if (weekly) return { kind: "weekly", yy: Number(weekly[1]), ww: Number(weekly[2]) };
  // old_alpha / old_beta ("a1.2.3", "b1.7.3", "c0.30_01c", "rd-132211", "inf-20100618"): Mojang's Java 8 era
  if (/^(a|b|c|rd-|inf-|in-)/i.test(v) && !/^\d/.test(v)) return { kind: "legacy" };
  // release / pre-release / rc: "1.21.11", "1.21.11-pre5", "26.4-rc-2", "1.14 Pre-Release 1"
  const m = /^(\d+(?:\.\d+)+)/.exec(v);
  if (m) return { kind: "release", nums: m[1].split(".").map(Number) };
  return { kind: "unknown" };
}

function releaseAtLeast(nums: number[], min: number[]): boolean {
  for (let i = 0; i < Math.max(nums.length, min.length); i++) {
    if ((nums[i] ?? 0) !== (min[i] ?? 0)) return (nums[i] ?? 0) > (min[i] ?? 0);
  }
  return true;
}

/** Java the game needs, from the version alone (static fallback when Mojang's package JSON is unavailable). */
export function minecraftJava(mcVersion: string): JavaVersion {
  const c = classifyMc(mcVersion);
  if (c.kind === "legacy") return 8;
  if (c.kind === "weekly") {
    if (c.yy >= 26) return 25;
    if (c.yy > 24 || (c.yy === 24 && c.ww >= 14)) return 21;
    if (c.yy > 21 || (c.yy === 21 && c.ww >= 19)) return 17; // 21w19a - 21w43a run on Java 16, the java17 image runs them
    return 8;
  }
  if (c.kind === "unknown") return 21;
  if (c.nums[0] >= 26) return 25;
  if (releaseAtLeast(c.nums, [1, 20, 5])) return 21;
  if (releaseAtLeast(c.nums, [1, 17])) return 17;
  return 8;
}

/**
 * Oldest Java a Velocity build runs on (Fill's per-build Java requirement): 4.x needs 25, 3.5.x needs 21, 3.4.x and older 17.
 * "latest" and anything unparseable resolve to the newest line, because the image's `latest` downloads the newest stable build.
 */
export function velocityMinJava(version: string): JavaVersion {
  const m = /^(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return 25;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major >= 4) return 25;
  if (major === 3 && minor >= 5) return 21;
  return 17;
}

/** Oldest Java a proxy build runs on. BungeeCord runs on Java 8+; Velocity depends on its version (17 when none is given). */
export function proxyMinJava(software: string, version?: string): JavaVersion | null {
  if (software === "VELOCITY") return version === undefined ? 17 : velocityMinJava(version);
  if (software === "BUNGEECORD") return 8;
  return null;
}

/** The Java version a Minecraft version needs (what "Automatic" picks). For proxies the version argument is the PROXY version. */
export function recommendedJava(mcVersion: string, software?: string): JavaVersion {
  if (software === "VELOCITY") return Math.max(21, velocityMinJava(mcVersion)) as JavaVersion;
  if (software === "BUNGEECORD") return 21;
  return minecraftJava(mcVersion);
}

/** java/image tag the server container uses when Automatic is picked: null = the image's :latest (Java 21), never for proxies (always an explicit tag). */
export function autoJavaVersion(mcVersion: string, software?: string): JavaVersion | null {
  const j = recommendedJava(mcVersion, software);
  return j === 21 && software !== "VELOCITY" && software !== "BUNGEECORD" ? null : j;
}

/** `code` + `vars` let the panel show the same verdict in another language (keys panel.tools.java.chk.<code>). */
export type JavaCheck = { level: "ok" | "warn" | "block"; message: string; code: "proxyBlock" | "proxyOk" | "match" | "block" | "old" | "newer"; vars: Record<string, string | number> };

/** Three-level check used before creation (block = will not start) and under the Java selector (warn = risky). */
export function checkJava(java: number, mcVersion: string, software?: string): JavaCheck {
  const proxyMin = software ? proxyMinJava(software, mcVersion) : null;
  if (proxyMin !== null) {
    const label = software === "VELOCITY" ? (/^[4-9]\./.test(mcVersion.trim()) ? "Velocity 4.x" : "Velocity") : "BungeeCord";
    if (java < proxyMin) return { level: "block", message: `${label} needs at least Java ${proxyMin}. Java ${java} will not start this proxy.`, code: "proxyBlock", vars: { label, min: proxyMin, java } };
    const rec = recommendedJava(mcVersion, software);
    return { level: "ok", message: `Java ${java} works for this proxy (Java ${rec} is recommended).`, code: "proxyOk", vars: { java, rec } };
  }
  const need = minecraftJava(mcVersion);
  if (java === need) return { level: "ok", message: `Perfect match. Minecraft ${mcVersion} is built for Java ${need}.`, code: "match", vars: { mc: mcVersion, need } };
  if (java < need) return { level: "block", message: `Minecraft ${mcVersion} needs at least Java ${need}. Java ${java} will not start this server.`, code: "block", vars: { mc: mcVersion, need, java } };
  if (need === 8) return { level: "warn", message: `Minecraft ${mcVersion} is old and usually only starts on Java 8. Newer Java may crash on startup.`, code: "old", vars: { mc: mcVersion } };
  return { level: "ok", message: `Java ${java} is newer than needed (Java ${need}), usually fine, and sometimes faster.`, code: "newer", vars: { java, need } };
}

/** Plain-English compatibility check shown under the Java Runtime selector. */
export function javaCompatibility(java: number, mcVersion: string, software?: string): { ok: boolean; message: string; code: JavaCheck["code"]; vars: JavaCheck["vars"] } {
  const c = checkJava(java, mcVersion, software);
  return { ok: c.level === "ok", message: c.message, code: c.code, vars: c.vars };
}

export const JAVA_INFO: Record<JavaVersion, string> = {
  25: "Newest Java. Required for Minecraft 26.1 and newer, optional (and often faster) on 1.21.x.",
  21: "Required for Minecraft 1.20.5 and newer (up to 1.21.x). The safe choice for modern servers.",
  17: "For Minecraft 1.17 – 1.20.4.",
  8: "For old versions like 1.8.9 – 1.16.5 (classic PvP servers).",
};

/** Docker image tag (java8 / java17 / java21 / java25) that runs a given Java requirement; Mojang's Java 16 (1.17.x) runs on java17. */
export function imageJava(major: number): JavaVersion {
  if (major <= 8) return 8;
  if (major <= 17) return 17;
  if (major <= 21) return 21;
  return 25;
}

/** Java runtime selection for Minecraft servers. */

export const JAVA_VERSIONS = [25, 21, 17, 8] as const;
export type JavaVersion = (typeof JAVA_VERSIONS)[number];

function parse(v: string): number[] {
  return v.split(".").map((n) => Number(n) || 0);
}

function atLeast(v: string, min: string): boolean {
  const a = parse(v);
  const b = parse(min);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

/** The Java version a Minecraft version needs (what "Automatic" picks). */
export function recommendedJava(mcVersion: string, software?: string): JavaVersion {
  if (software === "VELOCITY") return 21;
  if (!/^\d+\.\d+/.test(mcVersion)) return 21;
  if (atLeast(mcVersion, "1.20.5")) return 21;
  if (atLeast(mcVersion, "1.18")) return 17;
  if (atLeast(mcVersion, "1.17")) return 17;
  return 8;
}

/** Plain-English compatibility check shown under the Java Runtime selector. */
export function javaCompatibility(java: number, mcVersion: string, software?: string): { ok: boolean; message: string } {
  const need = recommendedJava(mcVersion, software);
  if (java === need) return { ok: true, message: `Perfect match — Minecraft ${mcVersion} is built for Java ${need}.` };
  if (need === 8 && java > 8) return { ok: false, message: `Minecraft ${mcVersion} is old and usually only starts on Java 8. Newer Java may crash on startup.` };
  if (java < need) return { ok: false, message: `Minecraft ${mcVersion} needs at least Java ${need}. Java ${java} will not start this server.` };
  return { ok: true, message: `Java ${java} is newer than needed (Java ${need}) — usually fine, and sometimes faster.` };
}

export const JAVA_INFO: Record<JavaVersion, string> = {
  25: "Newest Java — best performance for the latest 1.21.x servers.",
  21: "Required for Minecraft 1.20.5 and newer. The safe choice for modern servers.",
  17: "For Minecraft 1.17 – 1.20.4.",
  8: "For old versions like 1.8.9 – 1.16.5 (classic PvP servers).",
};

import type { JvmPreset } from "@prisma/client";

export const AIKAR_FLAGS = [
  "-XX:+UseG1GC",
  "-XX:+ParallelRefProcEnabled",
  "-XX:MaxGCPauseMillis=200",
  "-XX:+UnlockExperimentalVMOptions",
  "-XX:+DisableExplicitGC",
  "-XX:+AlwaysPreTouch",
  "-XX:G1NewSizePercent=30",
  "-XX:G1MaxNewSizePercent=40",
  "-XX:G1HeapRegionSize=8M",
  "-XX:G1ReservePercent=20",
  "-XX:G1HeapWastePercent=5",
  "-XX:G1MixedGCCountTarget=4",
  "-XX:InitiatingHeapOccupancyPercent=15",
  "-XX:G1MixedGCLiveThresholdPercent=90",
  "-XX:G1RSetUpdatingPauseTimePercent=5",
  "-XX:SurvivorRatio=32",
  "-XX:+PerfDisableSharedMem",
  "-XX:MaxTenuringThreshold=1",
  "-Dusing.aikars.flags=https://mcflags.emc.gs",
  "-Daikars.new.flags=true",
];

export const ZGC_FLAGS = ["-XX:+UseZGC", "-XX:+ZGenerational", "-XX:+AlwaysPreTouch", "-XX:+DisableExplicitGC"];

export const JVM_PRESETS: { value: JvmPreset; label: string; description: string }[] = [
  { value: "AIKAR", label: "Aikar's flags (G1GC)", description: "The community standard for Paper/Spigot servers." },
  { value: "ZGC", label: "Generational ZGC", description: "Ultra-low pause GC, best on Java 21+ with 8 GB+ RAM." },
  { value: "NONE", label: "JVM defaults", description: "No tuning flags, only your custom arguments." },
];

/** Heap size is the purchased RAM and is set by the panel; a customer's own -Xmx / -Xms (or the long-form equivalents) are dropped. */
const HEAP_SIZE_FLAG = /^-(?:Xmx|Xms|XX:(?:MaxHeapSize|InitialHeapSize|MaxRAM)=)/i;

export function stripHeapFlags(custom: string | null | undefined): string {
  return (custom ?? "").split(/\s+/).filter((f) => f && !HEAP_SIZE_FLAG.test(f)).join(" ");
}

export function jvmFlags(preset: JvmPreset, custom?: string | null): string[] {
  const base = preset === "AIKAR" ? AIKAR_FLAGS : preset === "ZGC" ? ZGC_FLAGS : [];
  const extra = stripHeapFlags(custom).split(/\s+/).filter(Boolean);
  return [...base, ...extra];
}

/** Max heap as a share of the plan: the rest of the container limit is for metaspace, Netty/direct buffers, thread stacks and the JVM itself. */
export const HEAP_FRACTION = 0.8;
const INIT_HEAP_MB = { server: 1024, proxy: 512 } as const;

/** itzg-style memory size: whole gigabytes as "1G", everything else in megabytes ("6553M"). */
function memSize(mb: number): string {
  return mb % 1024 === 0 ? `${mb / 1024}G` : `${mb}M`;
}

/**
 * Container JVM heap for a plan: starts small (1G for game servers, 512M for proxies) and may grow to 80% of the plan,
 * e.g. an 8 GB plan gets `-Xms1G -Xmx6553M`. The Docker memory limit stays at exactly the plan size (see dockerMemoryBytes).
 * The initial size never exceeds the maximum (a 1 GB plan starts at its 819M cap).
 */
export function heapSizing(ramGb: number, kind: "server" | "proxy"): { initMb: number; maxMb: number; init: string; max: string } {
  const maxMb = Math.max(256, Math.floor(Math.max(1, ramGb) * 1024 * HEAP_FRACTION));
  const initMb = Math.min(INIT_HEAP_MB[kind], maxMb);
  return { initMb, maxMb, init: memSize(initMb), max: memSize(maxMb) };
}

/** AlwaysPreTouch commits the whole heap at boot, which defeats starting small. */
export const withoutPreTouch = (flags: string[]): string[] => flags.filter((f) => !/^-XX:\+AlwaysPreTouch$/.test(f));

/** Aikar's published variant for heaps of 12 GB and up (larger young generation, bigger regions). */
const AIKAR_LARGE_HEAP: Record<string, string> = {
  "-XX:G1NewSizePercent=30": "-XX:G1NewSizePercent=40",
  "-XX:G1MaxNewSizePercent=40": "-XX:G1MaxNewSizePercent=50",
  "-XX:G1HeapRegionSize=8M": "-XX:G1HeapRegionSize=16M",
  "-XX:G1ReservePercent=20": "-XX:G1ReservePercent=15",
  "-XX:InitiatingHeapOccupancyPercent=15": "-XX:InitiatingHeapOccupancyPercent=20",
};

/**
 * JVM -XX / -D flags for a Docker container: the preset's flags minus AlwaysPreTouch, plus the customer's extras.
 * Aikar's flags are passed explicitly (not via USE_AIKAR_FLAGS) because the image's own list always includes AlwaysPreTouch.
 */
export function dockerJvmFlags(preset: JvmPreset, custom: string | null | undefined, maxHeapMb: number): string[] {
  const aikar = maxHeapMb >= 12 * 1024 ? AIKAR_FLAGS.map((f) => AIKAR_LARGE_HEAP[f] ?? f) : AIKAR_FLAGS;
  const base = preset === "AIKAR" ? aikar : preset === "ZGC" ? ZGC_FLAGS : [];
  const extra = stripHeapFlags(custom).split(/\s+/).filter(Boolean);
  return withoutPreTouch([...base, ...extra]);
}

export function startupCommand(ramGb: number, preset: JvmPreset, custom?: string | null, jar = "server.jar"): string {
  const heap = `${Math.max(1, ramGb) * 1024 - 512}M`;
  return ["java", `-Xms${heap}`, `-Xmx${heap}`, ...jvmFlags(preset, custom), "-jar", jar, "--nogui"].join(" ");
}

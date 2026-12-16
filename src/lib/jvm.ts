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

export function startupCommand(ramGb: number, preset: JvmPreset, custom?: string | null, jar = "server.jar"): string {
  const heap = `${Math.max(1, ramGb) * 1024 - 512}M`;
  return ["java", `-Xms${heap}`, `-Xmx${heap}`, ...jvmFlags(preset, custom), "-jar", jar, "--nogui"].join(" ");
}

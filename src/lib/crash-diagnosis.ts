import { isPlayerText } from "./player-text";

/** Plain-English crash explanations (pure — used by the watchdog and the console banner). */

export type CrashKindName = "CRASH" | "OOM";

export function detectOom(lines: string[]): boolean {
  return lines.some((l) => !isPlayerText(l) && /java\.lang\.OutOfMemoryError|OutOfMemoryError: (Java heap space|GC overhead|Metaspace)|Cannot allocate memory/i.test(l));
}

export function diagnose(kind: CrashKindName, restarted: boolean, loopStopped: boolean): { title: string; body: string; tips: string[] } {
  if (loopStopped) {
    return {
      title: "Auto-restart paused, the server crashed 3 times in 10 minutes",
      body: "To protect your world we stopped restarting it. Look at the red lines in the console just before the crash, fix the cause, then press Start.",
      tips: ["Remove or update the plugin named in the error", "Restore a backup from before the problem started", "Ask support, open a ticket and paste the error"],
    };
  }
  if (kind === "OOM") {
    return {
      title: restarted ? "Out of memory, restarted automatically" : "Out of memory",
      body: "Your server ran out of RAM (Java OutOfMemoryError), so Java had to stop. Too many players, chunks or heavy plugins for the memory you have.",
      tips: ["Lower view-distance / simulation-distance in Properties", "Pre-generate the world with the Chunky plugin", "Remove heavy plugins or mods you don't use", "Upgrade RAM in Billing & Domain"],
    };
  }
  return {
    title: restarted ? "Server crashed, restarted automatically" : "Server crashed",
    body: "The server stopped unexpectedly. It's usually a plugin or mod error, the red lines just before the crash show which one.",
    tips: ["Check the Errors filter in the console", "Update or remove the plugin mentioned in the error", "Make sure the Java runtime matches your Minecraft version"],
  };
}

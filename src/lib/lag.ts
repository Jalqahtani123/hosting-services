/** Beginner "Lag & TPS Profiler" — turns numbers into plain-English findings (pure, unit-tested). */

export type LagInput = {
  tpsAvg: number | null;
  tpsMin: number | null;
  ramPct: number | null;
  cpuPct: number | null;
  cpuCores: number;
  ramGb: number;
  viewDistance: number | null;
  simulationDistance: number | null;
  maxPlayers: number | null;
  players: number;
  plugins: number;
  software: string;
  jvmPreset: string;
  crashes24h: number;
  oom24h: number;
  worldMb: number | null;
};

export type Finding = { severity: "good" | "info" | "warn" | "bad"; title: string; detail: string; fix?: string; tool?: string };

export function analyzeLag(i: LagInput): { score: number; verdict: string; findings: Finding[] } {
  const f: Finding[] = [];
  if (i.tpsAvg === null) f.push({ severity: "info", title: "No TPS reading yet", detail: "Start the server and let it run for a minute. TPS (ticks per second) shows how smooth the game feels. 20 is perfect." });
  else if (i.tpsAvg >= 19.5) f.push({ severity: "good", title: `TPS is perfect (${i.tpsAvg.toFixed(1)})`, detail: "The server keeps up with the game at full speed." });
  else if (i.tpsAvg >= 17) f.push({ severity: "warn", title: `Slight lag (TPS ${i.tpsAvg.toFixed(1)})`, detail: "Players may notice small delays when mining or fighting.", fix: "Lower view-distance to 8 and simulation-distance to 6 in Properties.", tool: "properties" });
  else f.push({ severity: "bad", title: `Heavy lag (TPS ${i.tpsAvg.toFixed(1)})`, detail: "The server can't keep up, blocks and mobs will rubber-band.", fix: "Lower view/simulation distance, remove heavy plugins, and pre-generate the world with Chunky.", tool: "properties" });
  if (i.tpsMin !== null && i.tpsAvg !== null && i.tpsAvg - i.tpsMin > 4) f.push({ severity: "warn", title: "TPS drops in spikes", detail: `It dips to ${i.tpsMin.toFixed(1)} at times, usually world generation when players explore new land, or a big farm.`, fix: "Pre-generate the world with Chunky so new chunks don't load during play.", tool: "plugins" });

  if (i.ramPct !== null) {
    const ramPct = Math.min(100, Math.max(0, i.ramPct));
    // Java reserves its whole heap up front, so an idle server with a healthy TPS reads high without being in trouble.
    const idle = i.players === 0 && (i.tpsAvg === null || i.tpsAvg >= 19.5);
    if (ramPct >= 75 && idle) f.push({ severity: "info", title: `Memory reserved by Java (${ramPct.toFixed(0)}%)`, detail: "Java sets its memory aside when the server starts, so this reads high even with nobody online. It is normal and not a problem." });
    else if (ramPct >= 90) f.push({ severity: "bad", title: `RAM is almost full (${ramPct.toFixed(0)}%)`, detail: "Java spends lots of time freeing memory, which causes lag spikes and can crash the server.", fix: "Upgrade RAM, or remove heavy plugins/mods.", tool: "billing" });
    else if (ramPct >= 75) f.push({ severity: "warn", title: `RAM is getting full (${ramPct.toFixed(0)}%)`, detail: "Fine for now, but more players or a big build could push it over.", fix: "Consider upgrading RAM before your next event.", tool: "billing" });
    else f.push({ severity: "good", title: `RAM is healthy (${ramPct.toFixed(0)}% used)`, detail: "Plenty of memory headroom." });
  }
  if (i.cpuPct !== null && i.cpuPct > i.cpuCores * 90) f.push({ severity: "bad", title: "CPU is maxed out", detail: `The server is using ${i.cpuPct.toFixed(0)}% of its ${i.cpuCores} vCPU.`, fix: "Reduce redstone/mob farms or add CPU cores.", tool: "billing" });

  if (i.viewDistance !== null && i.viewDistance > 10) f.push({ severity: "warn", title: `View distance is high (${i.viewDistance})`, detail: "Each extra chunk ring multiplies the work per player.", fix: "8–10 looks almost the same and is much lighter.", tool: "properties" });
  if (i.simulationDistance !== null && i.simulationDistance > 8) f.push({ severity: "info", title: `Simulation distance ${i.simulationDistance}`, detail: "Mobs and crops are simulated far from players.", fix: "6 is a good balance for busy servers.", tool: "properties" });
  const perPlayerGb = i.maxPlayers ? i.ramGb / i.maxPlayers : null;
  if (perPlayerGb !== null && perPlayerGb < 0.12 && i.maxPlayers! > 20) f.push({ severity: "warn", title: `${i.maxPlayers} player slots for ${i.ramGb} GB`, detail: "That's very little memory per player if the server fills up.", fix: "Lower max-players or upgrade RAM.", tool: "properties" });
  if (i.plugins > 40) f.push({ severity: "warn", title: `${i.plugins} plugins installed`, detail: "Every plugin costs a little performance.", fix: "Disable the ones you don't use in Plugins.", tool: "plugins" });
  if (i.software === "VANILLA" && (i.tpsAvg ?? 20) < 19) f.push({ severity: "info", title: "Vanilla is the slowest server type", detail: "Paper runs the same worlds much faster and supports plugins.", fix: "Switch to Paper in Versions (take a backup first).", tool: "versions" });
  if (i.jvmPreset === "NONE") f.push({ severity: "info", title: "No performance flags", detail: "Aikar's flags reduce garbage-collection lag spikes.", fix: "Turn them on in Java Runtime.", tool: "java" });
  if (i.oom24h > 0) f.push({ severity: "bad", title: `Ran out of memory ${i.oom24h}× today`, detail: "The server crashed with OutOfMemoryError.", fix: "Upgrade RAM or lower view distance.", tool: "billing" });
  else if (i.crashes24h > 0) f.push({ severity: "warn", title: `Crashed ${i.crashes24h}× today`, detail: "Check the Errors filter in the console for the cause.", tool: "console" });
  if (i.worldMb !== null && i.worldMb > 8000) f.push({ severity: "info", title: `Big world (${(i.worldMb / 1024).toFixed(1)} GB)`, detail: "Large worlds take longer to back up and save.", fix: "Trim unused areas with a world border.", tool: "world" });

  const penalty = f.reduce((a, x) => a + (x.severity === "bad" ? 30 : x.severity === "warn" ? 12 : 0), 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const verdict = score >= 85 ? "Running smoothly" : score >= 60 ? "A few things to tune" : "Needs attention";
  return { score, verdict, findings: f.sort((a, b) => ["bad", "warn", "info", "good"].indexOf(a.severity) - ["bad", "warn", "info", "good"].indexOf(b.severity)) };
}

/** Beginner "Lag & TPS Profiler" — turns numbers into plain-English findings (pure, unit-tested). */

/** Shared thresholds: the Lag Profiler, the summary chips, the graphs and the lag warning all read these. */
export const LAG_THRESHOLDS = {
  /** TPS at or above this is "perfect" */
  tpsGood: 19.5,
  /** TPS below this is heavy lag; between this and tpsGood is slight lag */
  tpsBad: 17,
  ramWarnPct: 75,
  ramBadPct: 90,
  /** CPU is maxed out above this share of the vCPU limit */
  cpuBadFraction: 0.9,
  diskBadPct: 95,
} as const;

/** Colour tone for a TPS reading, in step with the profiler's wording. */
export function tpsTone(tps: number | null): "none" | "good" | "warn" | "bad" {
  if (tps === null) return "none";
  return tps >= LAG_THRESHOLDS.tpsGood ? "good" : tps >= LAG_THRESHOLDS.tpsBad ? "warn" : "bad";
}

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

/** `key` + `vars` let the panel show the finding in another language (keys panel.tools.lag.<key>.t / .d / .f). */
export type Finding = { severity: "good" | "info" | "warn" | "bad"; title: string; detail: string; fix?: string; tool?: string; key: string; vars: Record<string, string | number> };

export function analyzeLag(i: LagInput): { score: number; verdict: string; verdictKey: "smooth" | "tune" | "attention"; findings: Finding[] } {
  const f: Finding[] = [];
  if (i.tpsAvg === null) f.push({ severity: "info", title: "No TPS reading yet", detail: "Start the server and let it run for a minute. TPS (ticks per second) shows how smooth the game feels. 20 is perfect.", key: "noTps", vars: {} });
  else if (i.tpsAvg >= LAG_THRESHOLDS.tpsGood) f.push({ severity: "good", title: `TPS is perfect (${i.tpsAvg.toFixed(1)})`, detail: "The server keeps up with the game at full speed.", key: "tpsPerfect", vars: { tps: i.tpsAvg.toFixed(1) } });
  else if (i.tpsAvg >= LAG_THRESHOLDS.tpsBad) f.push({ severity: "warn", title: `Slight lag (TPS ${i.tpsAvg.toFixed(1)})`, detail: "Players may notice small delays when mining or fighting.", fix: "Lower view-distance to 8 and simulation-distance to 6 in Properties.", tool: "properties", key: "tpsSlight", vars: { tps: i.tpsAvg.toFixed(1) } });
  else f.push({ severity: "bad", title: `Heavy lag (TPS ${i.tpsAvg.toFixed(1)})`, detail: "The server can't keep up, blocks and mobs will rubber-band.", fix: "Lower view/simulation distance, remove heavy plugins, and pre-generate the world with Chunky.", tool: "properties", key: "tpsHeavy", vars: { tps: i.tpsAvg.toFixed(1) } });
  if (i.tpsMin !== null && i.tpsAvg !== null && i.tpsAvg - i.tpsMin > 4) f.push({ severity: "warn", title: "TPS drops in spikes", detail: `It dips to ${i.tpsMin.toFixed(1)} at times, usually world generation when players explore new land, or a big farm.`, fix: "Pre-generate the world with Chunky so new chunks don't load during play.", tool: "plugins", key: "spikes", vars: { min: i.tpsMin.toFixed(1) } });

  if (i.ramPct !== null) {
    const ramPct = Math.min(100, Math.max(0, i.ramPct));
    // Java reserves its whole heap up front, so an idle server with a healthy TPS reads high without being in trouble.
    const idle = i.players === 0 && (i.tpsAvg === null || i.tpsAvg >= LAG_THRESHOLDS.tpsGood);
    if (ramPct >= LAG_THRESHOLDS.ramWarnPct && idle) f.push({ severity: "info", title: `Memory reserved by Java (${ramPct.toFixed(0)}%)`, detail: "Java sets its memory aside when the server starts, so this reads high even with nobody online. It is normal and not a problem.", key: "ramReserved", vars: { pct: ramPct.toFixed(0) } });
    else if (ramPct >= LAG_THRESHOLDS.ramBadPct) f.push({ severity: "bad", title: `RAM is almost full (${ramPct.toFixed(0)}%)`, detail: "Java spends lots of time freeing memory, which causes lag spikes and can crash the server.", fix: "Upgrade RAM, or remove heavy plugins/mods.", tool: "billing", key: "ramFull", vars: { pct: ramPct.toFixed(0) } });
    else if (ramPct >= LAG_THRESHOLDS.ramWarnPct) f.push({ severity: "warn", title: `RAM is getting full (${ramPct.toFixed(0)}%)`, detail: "Fine for now, but more players or a big build could push it over.", fix: "Consider upgrading RAM before your next event.", tool: "billing", key: "ramGetting", vars: { pct: ramPct.toFixed(0) } });
    else f.push({ severity: "good", title: `RAM is healthy (${ramPct.toFixed(0)}% used)`, detail: "Plenty of memory headroom.", key: "ramHealthy", vars: { pct: ramPct.toFixed(0) } });
  }
  if (i.cpuPct !== null && i.cpuPct > i.cpuCores * 100 * LAG_THRESHOLDS.cpuBadFraction) f.push({ severity: "bad", title: "CPU is maxed out", detail: `The server is using ${i.cpuPct.toFixed(0)}% of its ${i.cpuCores} vCPU.`, fix: "Reduce redstone/mob farms or add CPU cores.", tool: "billing", key: "cpuMax", vars: { pct: i.cpuPct.toFixed(0), cores: i.cpuCores } });

  if (i.viewDistance !== null && i.viewDistance > 10) f.push({ severity: "warn", title: `View distance is high (${i.viewDistance})`, detail: "Each extra chunk ring multiplies the work per player.", fix: "8–10 looks almost the same and is much lighter.", tool: "properties", key: "viewHigh", vars: { n: i.viewDistance } });
  if (i.simulationDistance !== null && i.simulationDistance > 8) f.push({ severity: "info", title: `Simulation distance ${i.simulationDistance}`, detail: "Mobs and crops are simulated far from players.", fix: "6 is a good balance for busy servers.", tool: "properties", key: "simHigh", vars: { n: i.simulationDistance } });
  const perPlayerGb = i.maxPlayers ? i.ramGb / i.maxPlayers : null;
  if (perPlayerGb !== null && perPlayerGb < 0.12 && i.maxPlayers! > 20) f.push({ severity: "warn", title: `${i.maxPlayers} player slots for ${i.ramGb} GB`, detail: "That's very little memory per player if the server fills up.", fix: "Lower max-players or upgrade RAM.", tool: "properties", key: "slots", vars: { players: i.maxPlayers!, ram: i.ramGb } });
  if (i.plugins > 40) f.push({ severity: "warn", title: `${i.plugins} plugins installed`, detail: "Every plugin costs a little performance.", fix: "Disable the ones you don't use in Plugins.", tool: "plugins", key: "plugins", vars: { n: i.plugins } });
  if (i.software === "VANILLA" && (i.tpsAvg ?? 20) < 19) f.push({ severity: "info", title: "Vanilla is the slowest server type", detail: "Paper runs the same worlds much faster and supports plugins.", fix: "Switch to Paper in Versions (take a backup first).", tool: "versions", key: "vanilla", vars: {} });
  if (i.jvmPreset === "NONE") f.push({ severity: "info", title: "No performance flags", detail: "Aikar's flags reduce garbage-collection lag spikes.", fix: "Turn them on in Java Runtime.", tool: "java", key: "noFlags", vars: {} });
  if (i.oom24h > 0) f.push({ severity: "bad", title: `Ran out of memory ${i.oom24h}× today`, detail: "The server crashed with OutOfMemoryError.", fix: "Upgrade RAM or lower view distance.", tool: "billing", key: "oom", vars: { n: i.oom24h } });
  else if (i.crashes24h > 0) f.push({ severity: "warn", title: `Crashed ${i.crashes24h}× today`, detail: "Check the Errors filter in the console for the cause.", tool: "console", key: "crashes", vars: { n: i.crashes24h } });
  if (i.worldMb !== null && i.worldMb > 8000) f.push({ severity: "info", title: `Big world (${(i.worldMb / 1024).toFixed(1)} GB)`, detail: "Large worlds take longer to back up and save.", fix: "Trim unused areas with a world border.", tool: "world", key: "bigWorld", vars: { gb: (i.worldMb / 1024).toFixed(1) } });

  const penalty = f.reduce((a, x) => a + (x.severity === "bad" ? 30 : x.severity === "warn" ? 12 : 0), 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const verdictKey = score >= 85 ? "smooth" : score >= 60 ? "tune" : "attention";
  const verdict = { smooth: "Running smoothly", tune: "A few things to tune", attention: "Needs attention" }[verdictKey];
  return { score, verdict, verdictKey, findings: f.sort((a, b) => ["bad", "warn", "info", "good"].indexOf(a.severity) - ["bad", "warn", "info", "good"].indexOf(b.severity)) };
}

/**
 * Pure helpers for the public /demo panel. Everything here is a deterministic simulation: no network, no database,
 * no clock and no random source, so server and browser always render the same first frame.
 */
import { diagnoseLog, type Diagnosis } from "./log-diagnosis";
import { insertCode } from "./motd";
import { toolsFor, type ToolDef, type ToolId } from "@/components/panel/tools";
import { MAX_COORD, MAX_NETHER_INPUT, formatCoord, netherToOverworld, overworldToNether, parseCoord } from "./coords";

export const DEMO_HOST = "demo-smp.driftpvp.fun";
export const DEMO_PORT = 25601;
export const DEMO_ADDRESS = `${DEMO_HOST}:${DEMO_PORT}`;
export const DEMO_RAM_MB = 4096;
export const DEMO_SERVER_NAME = "DriftPVP Practice";
export const DEMO_PLAYERS = ["Steve", "Alex", "Notch", "Dream_PvP"] as const;
export const DEMO_MAX_PLAYERS = 40;

/* ── Status ────────────────────────────────────────────────────────────── */

/**
 * The demo server is always up. The only other states exist for the Crash Doctor's diagnosis simulation: a simulated
 * crash and the restart that follows "Apply fix". There is no way to start or stop the demo server.
 */
export type DemoState = "ONLINE" | "STARTING" | "CRASHED";

/* ── Telemetry ─────────────────────────────────────────────────────────── */

export type Metrics = { cpu: number; ramMb: number; tps: number; players: number };

/** Small deterministic jitter in [-1, 1) from an integer tick. */
export function jitter(tick: number): number {
  let x = (Math.imul(tick | 0, 1103515245) + 12345) >>> 0;
  x = (Math.imul(x ^ (x >>> 15), 2246822519) + 3266489917) >>> 0;
  return ((x >>> 8) % 2000) / 1000 - 1;
}

export function sampleMetrics(state: DemoState, tick: number): Metrics {
  const wave = Math.sin(tick / 3);
  if (state === "ONLINE") {
    return {
      cpu: Math.round(34 + wave * 9 + jitter(tick) * 4),
      ramMb: Math.round(3300 + wave * 140 + jitter(tick + 7) * 60),
      tps: Math.min(20, Math.round((19.9 + jitter(tick + 3) * 0.15) * 100) / 100),
      players: DEMO_PLAYERS.length,
    };
  }
  if (state === "STARTING") return { cpu: Math.round(82 + jitter(tick) * 8), ramMb: 1400 + (Math.abs(tick) % 6) * 120, tps: 0, players: 0 };
  return { cpu: 0, ramMb: 0, tps: 0, players: 0 };
}

/** Network traffic (in + out, KB/s) of the demo server; zero when it is down. */
export function sampleNet(state: DemoState, tick: number): number {
  const wave = Math.sin(tick / 4);
  if (state === "ONLINE") return Math.max(0, Math.round((38 + wave * 12 + jitter(tick + 11) * 5) * 10) / 10);
  if (state === "STARTING") return Math.max(0, Math.round((9 + jitter(tick + 5) * 3) * 10) / 10);
  return 0;
}

/** The tick at which the server entered a state. The first entry is the state at tick 0 (and before). */
export type DemoPhase = { state: DemoState; from: number };
export const MAX_SERIES_POINTS = 120;
export const SERIES_POINTS = 60;
/** Adds a state change and drops history no chart window can show: every phase inside the window, plus the one phase in force at its start (so older ticks keep the right state). Hard-capped. */
export function pushPhase(phases: readonly DemoPhase[], state: DemoState, tick: number): DemoPhase[] {
  const edge = tick - MAX_SERIES_POINTS;
  const all = [...phases, { state, from: tick }];
  let base = -1;
  all.forEach((p, i) => { if (p.from <= edge) base = i; });
  return all.slice(Math.max(base, 0)).slice(-64);
}
export type DemoSeries = { cpu: number[]; net: number[] };

/**
 * The last `n` samples (oldest first, ending at `tick`) of CPU % and network KB/s for the console chart. Each point uses
 * the state the server was in at that tick, so a simulated crash shows as a drop to zero. Pure: the same arguments always
 * give the same arrays, and the length is bounded.
 */
export function sampleSeries(phases: readonly DemoPhase[], tick: number, n: number = SERIES_POINTS): DemoSeries {
  const count = Math.max(2, Math.min(MAX_SERIES_POINTS, Math.floor(n) || 0));
  const stateAt = (t: number): DemoState => {
    let st: DemoState = phases[0]?.state ?? "ONLINE";
    for (const p of phases) if (p.from <= t) st = p.state;
    return st;
  };
  const cpu: number[] = [];
  const net: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = tick - (count - 1) + i;
    const st = stateAt(t);
    cpu.push(Math.max(0, Math.min(100, sampleMetrics(st, t).cpu)));
    net.push(sampleNet(st, t));
  }
  return { cpu, net };
}

export const pct = (value: number, max: number) => Math.max(0, Math.min(100, Math.round((value / max) * 100)));

/* ── Console ───────────────────────────────────────────────────────────── */

export type ConsoleResult = { lines: string[]; unknown?: boolean };

export const HELP_LINES = [
  "Demo commands:",
  "  /help            show this list",
  "  /list            who is online",
  "  /tps             server tick rate",
  "  /say <message>   broadcast to all players",
];

/** Handles one typed line. A server that is not running answers nothing useful, exactly like the real console. */
export function runDemoCommand(input: string, state: DemoState, metrics: Metrics): ConsoleResult {
  const raw = input.trim().replace(/^\//, "");
  if (!raw) return { lines: [] };
  const [cmd, ...rest] = raw.split(/\s+/);
  const name = cmd.toLowerCase();
  if (name === "help" || name === "?") return { lines: HELP_LINES };
  if (state !== "ONLINE") return { lines: ["[Demo] The server is not running right now."] };
  switch (name) {
    case "list":
      return { lines: [`There are ${DEMO_PLAYERS.length} of a max of ${DEMO_MAX_PLAYERS} players online: ${DEMO_PLAYERS.join(", ")}`] };
    case "tps": {
      const t = metrics.tps.toFixed(1);
      return { lines: [`TPS from last 1m, 5m, 15m: ${t}, ${t}, ${t}`] };
    }
    case "say": {
      const msg = rest.join(" ").slice(0, 200);
      return msg ? { lines: [`[Server] ${msg}`] } : { lines: ["Usage: /say <message>"] };
    }
    default:
      return { lines: [`Unknown command "${name}". Type /help for the demo commands.`], unknown: true };
  }
}

/* ── Crash & diagnose ──────────────────────────────────────────────────── */

export const DEMO_CRASH_LOG = [
  "[12:41:07] [Server thread/WARN]: Can't keep up! Is the server overloaded? Running 4213ms behind",
  "[12:41:09] [Server thread/ERROR]: Exception in thread \"Server thread\"",
  "[12:41:09] [Server thread/ERROR]: java.lang.OutOfMemoryError: Java heap space",
  "[12:41:09] [Server thread/ERROR]:     at net.minecraft.world.level.chunk.LevelChunk.<init>(LevelChunk.java:112)",
  "[12:41:10] [Server thread/INFO]: Stopping server",
  "[12:41:10] [Server thread/ERROR]: This crash report has been saved to: ./crash-reports/crash-demo-server.txt",
];

/** How long the STARTING state after "Apply fix" lasts before the server is online again. */
export const TRANSITION_MS = 1600;

/** The state a simulated crash moves to; only a running server can crash. */
export function crashTransition(state: DemoState): "CRASHED" | null {
  return state === "ONLINE" ? "CRASHED" : null;
}

/** "Apply fix" restarts the crashed demo server: STARTING, then ONLINE after TRANSITION_MS (the panel schedules it). */
export function fixTransition(): { during: DemoState; after: DemoState } {
  return { during: "STARTING", after: "ONLINE" };
}

export function diagnoseDemoCrash(lines: string[] = DEMO_CRASH_LOG): Diagnosis | null {
  return diagnoseLog(lines)[0] ?? null;
}

/* ── Plugins, mods and packs ───────────────────────────────────────────── */

export type DemoSource = "Modrinth" | "CurseForge";
export type DemoAddon = { id: string; name: string; file: string; source: DemoSource; downloads: number; description: string; kind: "plugin" | "mod" };

export const DEMO_ADDONS: readonly DemoAddon[] = [
  { id: "luckperms", name: "LuckPerms", file: "LuckPerms-5.4.131", source: "Modrinth", downloads: 4_800_000, kind: "plugin", description: "Fast permissions plugin with a web editor. Groups, tracks and per-world rules." },
  { id: "worldedit", name: "WorldEdit", file: "WorldEdit-7.3.4", source: "CurseForge", downloads: 38_200_000, kind: "plugin", description: "In-game map editor for big builds. Select, copy, paste and undo in one command." },
  { id: "essentialsx", name: "EssentialsX", file: "EssentialsX-2.20.1", source: "Modrinth", downloads: 9_100_000, kind: "plugin", description: "The core commands every survival server needs: homes, warps, kits and economy." },
  { id: "lithium", name: "Lithium", file: "lithium-fabric-0.12.1", source: "Modrinth", downloads: 31_500_000, kind: "mod", description: "Game logic optimisations that cut tick time without changing vanilla behaviour." },
  { id: "jei", name: "Just Enough Items", file: "jei-1.20.1-15.3", source: "CurseForge", downloads: 262_000_000, kind: "mod", description: "Browse every item and recipe in the game, with quick lookup by ingredient." },
];

export type DemoPack = { id: string; name: string; source: DemoSource; downloads: number; description: string; size: string };

export const DEMO_PACKS: readonly DemoPack[] = [
  { id: "faithful", name: "Faithful 32x", source: "Modrinth", downloads: 18_400_000, size: "42 MB", description: "Vanilla look at double the resolution. Same style, sharper edges." },
  { id: "fresh", name: "Fresh Animations", source: "CurseForge", downloads: 52_000_000, size: "18 MB", description: "Smooth, lively mob animations that work with every vanilla texture pack." },
  { id: "bare", name: "Bare Bones", source: "Modrinth", downloads: 7_300_000, size: "6 MB", description: "Flat, clean textures that keep FPS high on any device." },
];

export function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

export function jarFileName(file: string, enabled: boolean): string {
  return `${file}.jar${enabled ? "" : ".disabled"}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export const MAX_PACK_BYTES = 250 * 1024 * 1024;

export type PackReason = "ok" | "notZip" | "empty" | "tooLarge";
/** `reason` lets the UI show the message in the visitor's language; `message` is the English text. */
export type PackPreview = { ok: boolean; reason: PackReason; name: string; sizeLabel: string; message: string };

/** Reads only the name and size a browser reports for a dropped file; nothing is read or uploaded. */
export function previewPackFile(file: { name: string; size: number }): PackPreview {
  const name = file.name.slice(0, 120);
  const sizeLabel = formatBytes(file.size);
  if (!/\.zip$/i.test(name)) return { ok: false, reason: "notZip", name, sizeLabel, message: "Only .zip resource packs are accepted." };
  if (file.size <= 0) return { ok: false, reason: "empty", name, sizeLabel, message: "This file is empty." };
  if (file.size > MAX_PACK_BYTES) return { ok: false, reason: "tooLarge", name, sizeLabel, message: `Too large. Minecraft clients accept packs up to ${formatBytes(MAX_PACK_BYTES)}.` };
  return { ok: true, reason: "ok", name, sizeLabel, message: "Looks good. On a real server this becomes your resource pack and players get it on join." };
}

/* ── MOTD ──────────────────────────────────────────────────────────────── */

export const DEFAULT_DEMO_MOTD = "&6&lDemo SMP &7» &aSurvival &7Season 4";
export const MOTD_MAX = 60;
export const MOTD_PRESETS: readonly { label: string; value: string }[] = [
  { label: "Gold & green", value: DEFAULT_DEMO_MOTD },
  { label: "Ice", value: "&b&lDriftPVP &3» &fKitPvP &7Join now" },
  { label: "Rainbow", value: "&c&lR&6&la&e&li&a&ln&b&lb&9&lo&d&lw &7Realm" },
];

/**
 * Inserts a "&6"-style code at the remembered caret/selection (start of the line when there is none) without ever
 * exceeding MOTD_MAX: a code that would not fit is skipped whole, so a half code like a trailing "&" is never left behind.
 */
export function insertMotdCode(value: string, code: string, start: number | null, end: number | null = start): { value: string; caret: number } {
  const r = insertCode(value, code, start, end);
  if (r.value.length <= MOTD_MAX) return r;
  return { value, caret: Math.min(Math.max(0, end ?? start ?? 0), value.length) };
}

/* ── Minecraft tools ───────────────────────────────────────────────────── */

export type NetherMode = "toNether" | "toOverworld";

export function netherCalc(mode: NetherMode, xText: string, zText: string): string | null {
  const max = mode === "toNether" ? MAX_COORD : MAX_NETHER_INPUT;
  const x = parseCoord(xText, max);
  const z = parseCoord(zText, max);
  if (x === null || z === null) return null;
  return formatCoord(mode === "toNether" ? overworldToNether(x, z) : netherToOverworld(x, z));
}

export type RestartStep = { at: string; text: string; kind: "warn" | "final" | "restart"; minutes: number };

const pad = (n: number) => String(n).padStart(2, "0");

/** Warning ladder shown before a scheduled restart ("04:00" -> 03:55, 03:59, 04:00). Null when the time is invalid. */
export function smartRestartPreview(time: string, warnMinutes: number): RestartStep[] | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59 || !Number.isInteger(warnMinutes) || warnMinutes < 1 || warnMinutes > 30) return null;
  const total = h * 60 + min;
  const at = (offset: number) => {
    const v = (((total - offset) % 1440) + 1440) % 1440;
    return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
  };
  const steps: RestartStep[] = [{ at: at(warnMinutes), text: `Players are warned: restarting in ${warnMinutes} minute${warnMinutes === 1 ? "" : "s"}`, kind: "warn", minutes: warnMinutes }];
  if (warnMinutes > 1) steps.push({ at: at(1), text: "Final warning: restarting in 1 minute", kind: "final", minutes: 1 });
  steps.push({ at: at(0), text: "World is saved, then the server restarts", kind: "restart", minutes: 0 });
  return steps;
}

/* ── Swatch contrast ───────────────────────────────────────────────────── */

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
function luminance(hex: string): number {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Whichever of black or white reads better on this swatch colour. */
export function swatchTextColor(hex: string): "#000000" | "#ffffff" {
  return contrastRatio(hex, "#000000") >= contrastRatio(hex, "#ffffff") ? "#000000" : "#ffffff";
}

/* ── Tabs / deep links ─────────────────────────────────────────────────── */

/** The demo server runs Paper, so its tab list is exactly what the real panel shows for a Paper server. */
export const DEMO_SOFTWARE = "PAPER";
export const DEMO_TOOLS: readonly ToolDef[] = toolsFor(DEMO_SOFTWARE);
export type DemoTabId = Exclude<ToolId, "proxy">;
export const DEMO_TAB_IDS: readonly DemoTabId[] = DEMO_TOOLS.map((t) => t.id as DemoTabId);

/** Tab ids of the first demo, still used by old links (`/demo?tab=addons` on the landing page). */
export const LEGACY_TAB_ALIASES: Readonly<Record<string, DemoTabId>> = { power: "console", addons: "plugins", packs: "resourcepack", tools: "mctools" };

/** `/demo?tab=plugins` or a legacy alias -> a real tab id. Anything unknown, repeated or missing falls back to the console. */
export function resolveDemoTab(raw: string | string[] | undefined | null): DemoTabId {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== "string") return "console";
  const direct = DEMO_TAB_IDS.find((id) => id === v);
  if (direct) return direct;
  return Object.hasOwn(LEGACY_TAB_ALIASES, v) ? LEGACY_TAB_ALIASES[v] : "console";
}

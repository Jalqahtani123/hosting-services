import type { ServerStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { folderSizeMb } from "../disk";
import { serverDataDir } from "../server-paths";
import { mockGamerule } from "./mock-gamerules";
import { classifyLine, type LogLine, type ProvisionerAdapter, type ServerWithNode, type Telemetry } from "./types";

type MockState = {
  status: ServerStatus;
  startedAt: number | null;
  logs: LogLine[];
  players: string[];
  cpu: number;
  mem: number;
  tps: number;
  lastTs: number;
  rx: number;
  tx: number;
  timers: NodeJS.Timeout[];
  /** Game rule values by catalogue id (Minecraft defaults until set). */
  rules: Map<string, boolean | number>;
};

const g = globalThis as unknown as { __mockServers?: Map<string, MockState> };
const store = (g.__mockServers ??= new Map<string, MockState>());

const NAMES = ["Steve", "Alex", "Notch_Fan", "xX_PvP_Xx", "CrystalGod", "MaceMain", "Builder42", "DriftKing"];

function state(server: ServerWithNode): MockState {
  let s = store.get(server.id);
  if (!s) {
    const running = server.status === "RUNNING";
    s = {
      status: running ? "RUNNING" : server.status === "SUSPENDED" ? "SUSPENDED" : "STOPPED",
      startedAt: running ? Date.now() - 1000 * 60 * 37 : null,
      logs: [],
      players: running ? NAMES.slice(0, 2) : [],
      cpu: 12,
      mem: server.ramGb * 1024 * 0.45,
      tps: 20,
      lastTs: 0,
      rx: 0,
      tx: 0,
      timers: [],
      rules: new Map(),
    };
    store.set(server.id, s);
    if (running) push(s, "[panel] Attached to running server (mock provisioner).");
  }
  return s;
}

function push(s: MockState, text: string) {
  const ts = Math.max(Date.now(), s.lastTs + 1);
  s.lastTs = ts;
  const stamp = new Date(ts).toISOString().slice(11, 19);
  const line = text.startsWith("[panel]") || text.startsWith(">") ? text : `[${stamp} INFO]: ${text}`;
  s.logs.push({ ts, text: line, level: classifyLine(line) });
  if (s.logs.length > 500) s.logs.splice(0, s.logs.length - 500);
}

function pushRaw(s: MockState, level: "WARN" | "ERROR", text: string) {
  const ts = Math.max(Date.now(), s.lastTs + 1);
  s.lastTs = ts;
  const line = `[${new Date(ts).toISOString().slice(11, 19)} ${level}]: ${text}`;
  s.logs.push({ ts, text: line, level: classifyLine(line) });
}

async function setDbStatus(id: string, status: ServerStatus) {
  await prisma.server.update({ where: { id }, data: { status, ...(status === "RUNNING" ? { lastStartedAt: new Date() } : {}) } }).catch(() => undefined);
}

function clearTimers(s: MockState) {
  s.timers.forEach(clearTimeout);
  s.timers = [];
}

function boot(server: ServerWithNode, s: MockState) {
  clearTimers(s);
  s.status = "STARTING";
  const sw = server.software;
  const steps: [number, string][] = [
    [200, `[panel] Starting ${sw} ${server.version} with ${server.ramGb} GB RAM (${server.jvmPreset} flags)`],
    [600, `Starting minecraft server version ${server.version}`],
    [900, "Loading properties"],
    [1200, `Default game type: SURVIVAL`],
    [1500, `Starting Minecraft server on *:${server.port ?? 25565}`],
    [1900, sw === "PAPER" || sw === "PURPUR" ? "Paper: Using 4 threads for Netty based IO" : "Using epoll channel type"],
    [2400, 'Preparing level "world"'],
    [3000, "Preparing start region for dimension minecraft:overworld"],
    [3600, "Time elapsed: 1843 ms"],
  ];
  for (const [ms, text] of steps) s.timers.push(setTimeout(() => push(s, text), ms));
  s.timers.push(
    setTimeout(() => {
      s.status = "RUNNING";
      s.startedAt = Date.now();
      s.tps = 20;
      push(s, `Done (3.912s)! For help, type "help"`);
      void setDbStatus(server.id, "RUNNING");
      // simulate a player joining shortly after boot
      s.timers.push(
        setTimeout(() => {
          if (s.status !== "RUNNING") return;
          const name = NAMES[Math.floor(Math.random() * NAMES.length)];
          if (!s.players.includes(name)) s.players.push(name);
          push(s, `${name} joined the game`);
        }, 6000),
      );
    }, 4200),
  );
}

function shutdown(server: ServerWithNode, s: MockState, kill = false) {
  clearTimers(s);
  if (kill) {
    pushRaw(s, "WARN", "Process killed by user (SIGKILL)");
    s.status = "STOPPED";
    s.startedAt = null;
    s.players = [];
    void setDbStatus(server.id, "STOPPED");
    return;
  }
  s.status = "STOPPING";
  push(s, "Stopping the server");
  s.timers.push(setTimeout(() => push(s, "Saving players"), 400));
  s.timers.push(setTimeout(() => push(s, "Saving worlds"), 800));
  s.timers.push(
    setTimeout(() => {
      push(s, "ThreadedAnvilChunkStorage: All dimensions are saved");
      s.status = "STOPPED";
      s.startedAt = null;
      s.players = [];
      void setDbStatus(server.id, "STOPPED");
    }, 1500),
  );
}

export const mockAdapter: ProvisionerAdapter = {
  kind: "MOCK",

  async install(server) {
    const s = state(server);
    s.status = "STOPPED";
    push(s, `[panel] Installed ${server.software} ${server.version} on ${server.node?.name ?? "local node"} (mock).`);
    return {};
  },

  async power(server, action) {
    const s = state(server);
    switch (action) {
      case "start":
        if (s.status === "RUNNING" || s.status === "STARTING") return s.status;
        boot(server, s);
        return "STARTING";
      case "stop":
        if (s.status === "STOPPED") return "STOPPED";
        shutdown(server, s);
        return "STOPPING";
      case "kill":
        shutdown(server, s, true);
        return "STOPPED";
      case "restart":
        shutdown(server, s);
        s.timers.push(setTimeout(() => boot(server, s), 1800));
        return "STOPPING";
    }
  },

  async telemetry(server): Promise<Telemetry> {
    const s = state(server);
    const running = s.status === "RUNNING";
    if (running) {
      const load = 8 + s.players.length * 6;
      s.cpu = Math.max(2, Math.min(server.cpuCores * 100, s.cpu + (load - s.cpu) * 0.3 + (Math.random() - 0.5) * 8));
      const target = server.ramGb * 1024 * (0.42 + s.players.length * 0.04);
      s.mem = Math.max(400, Math.min(server.ramGb * 1024, s.mem + (target - s.mem) * 0.2 + (Math.random() - 0.5) * 120));
      s.tps = Math.max(14, Math.min(20, s.tps + (Math.random() - 0.45) * 0.6));
      if (Math.random() < 0.03 && s.players.length < 8) {
        const name = NAMES[Math.floor(Math.random() * NAMES.length)];
        if (!s.players.includes(name)) {
          s.players.push(name);
          push(s, `${name} joined the game`);
        }
      } else if (Math.random() < 0.02 && s.players.length > 0) {
        const name = s.players.pop()!;
        push(s, `${name} left the game`);
      }
    } else if (s.status === "STARTING") {
      s.cpu = 60 + Math.random() * 40;
      s.mem = Math.min(server.ramGb * 1024, s.mem + 200);
    } else {
      s.cpu = 0;
      s.mem = 0;
    }
    if (running) {
      // simulated traffic: keep-alives plus ~6 KB/s per player
      s.rx += Math.round(2_000 + s.players.length * 6_000 * (0.7 + Math.random() * 0.6)) * 3;
      s.tx += Math.round(4_000 + s.players.length * 14_000 * (0.7 + Math.random() * 0.6)) * 3;
    }
    return {
      status: s.status,
      cpuPercent: Math.round(s.cpu * 10) / 10,
      memoryMb: Math.round(s.mem),
      memoryLimitMb: server.ramGb * 1024,
      tps: running ? Math.round(s.tps * 100) / 100 : null,
      players: running ? s.players.length : 0,
      maxPlayers: 20,
      playerNames: running ? [...s.players] : [],
      uptimeSec: s.startedAt ? Math.floor((Date.now() - s.startedAt) / 1000) : 0,
      diskMb: await folderSizeMb(serverDataDir(server)),
      netRxBytes: s.rx,
      netTxBytes: s.tx,
      at: Date.now(),
    };
  },

  async logs(server, since) {
    const s = state(server);
    return s.logs.filter((l) => l.ts > since);
  },

  async command(server, raw) {
    const s = state(server);
    const command = raw.replace(/^\//, "").trim();
    push(s, `> ${command}`);
    if (s.status !== "RUNNING") {
      push(s, "[panel] Server is not running, command was not delivered.");
      return;
    }
    if (/^gamerule(\s|$)/.test(command)) return mockGamerule(s.rules, server.version, command);
    const [cmd, ...args] = command.split(/\s+/);
    switch (cmd) {
      case "list":
        push(s, `There are ${s.players.length} of a max of 20 players online: ${s.players.join(", ")}`);
        break;
      case "tps":
        push(s, `TPS from last 1m, 5m, 15m: ${s.tps.toFixed(1)}, ${Math.min(20, s.tps + 0.2).toFixed(1)}, 20.0`);
        break;
      case "op":
        push(s, args[0] ? `Made ${args[0]} a server operator` : "Usage: /op <player>");
        break;
      case "deop":
        push(s, args[0] ? `Made ${args[0]} no longer a server operator` : "Usage: /deop <player>");
        break;
      case "whitelist":
        push(s, args[0] === "on" ? "Whitelist is now turned on" : args[0] === "off" ? "Whitelist is now turned off" : `Whitelist: ${args.join(" ")}`);
        break;
      case "save-all":
        push(s, "Saving the game (this may take a moment!)");
        setTimeout(() => push(s, "Saved the game"), 600);
        break;
      case "say":
        push(s, `[Server] ${args.join(" ")}`);
        break;
      case "stop":
        shutdown(server, s);
        break;
      case "kick":
        if (args[0] && s.players.includes(args[0])) {
          s.players = s.players.filter((p) => p !== args[0]);
          push(s, `Kicked ${args[0]}: Kicked by an operator`);
        } else push(s, "No player was found");
        break;
      // Simulation-only helpers so the crash/OOM watchdog can be tried without a real server.
      case "debug-oom":
        pushRaw(s, "ERROR", "Exception in server tick loop");
        pushRaw(s, "ERROR", "java.lang.OutOfMemoryError: Java heap space");
        push(s, "\tat net.minecraft.server.level.ChunkMap.tick(ChunkMap.java:1180)");
        clearTimers(s);
        s.status = "CRASHED";
        s.startedAt = null;
        s.players = [];
        void setDbStatus(server.id, "CRASHED");
        break;
      case "debug-crash":
        pushRaw(s, "ERROR", "Encountered an unexpected exception");
        pushRaw(s, "ERROR", "java.lang.NullPointerException: Cannot invoke \"org.bukkit.World.getName()\" because \"world\" is null");
        clearTimers(s);
        s.status = "CRASHED";
        s.startedAt = null;
        s.players = [];
        void setDbStatus(server.id, "CRASHED");
        break;
      case "help":
        push(s, "Available: list, tps, op, deop, whitelist, save-all, say, kick, stop");
        break;
      default:
        pushRaw(s, "WARN", `Unknown or incomplete command, see below for error: ${command}`);
    }
  },

  async applyStartup(server) {
    const s = state(server);
    push(s, `[panel] Startup updated: ${server.ramGb} GB RAM, ${server.software} ${server.version}, ${server.jvmPreset} flags.`);
  },

  async destroy(server) {
    const s = store.get(server.id);
    if (s) clearTimers(s);
    store.delete(server.id);
  },
};

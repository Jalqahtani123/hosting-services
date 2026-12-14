import { craftyAction, craftyCommand, craftyLogs, getCraftyServer } from "../crafty";
import { newLines } from "../crafty-parse";
import { classifyLine, ProvisionerError, type LogLine, type ProvisionerAdapter, type ServerWithNode, type Telemetry } from "./types";

/** Servers that still live in Crafty Controller but are billed & managed from this panel (migration bridge). */

type LogState = { lines: string[]; buffer: LogLine[]; lastTs: number };
const g = globalThis as unknown as { __craftyLogState?: Map<string, LogState> };

function id(server: ServerWithNode): string {
  if (!server.craftyId) throw new ProvisionerError("This server is not linked to a Crafty Controller server");
  return server.craftyId;
}

export const craftyAdapter: ProvisionerAdapter = {
  kind: "CRAFTY",
  async install() {
    throw new ProvisionerError("Crafty-linked servers are created in Crafty Controller, then linked from Admin → Crafty monitor.");
  },
  async power(server, action) {
    await craftyAction(id(server), action);
    return action === "start" || action === "restart" ? "STARTING" : "STOPPED";
  },
  async telemetry(server): Promise<Telemetry> {
    const s = await getCraftyServer(id(server));
    return {
      status: s.crashed ? "CRASHED" : s.running ? "RUNNING" : "STOPPED",
      cpuPercent: s.cpuPercent,
      memoryMb: s.memMb,
      memoryLimitMb: server.ramGb * 1024,
      tps: null,
      players: s.players,
      maxPlayers: s.maxPlayers,
      playerNames: s.playerNames,
      uptimeSec: s.running && s.startedAt ? Math.max(0, Math.floor((Date.now() - new Date(s.startedAt).getTime()) / 1000)) : 0,
      diskMb: null,
      netRxBytes: null,
      netTxBytes: null,
      at: Date.now(),
    };
  },
  async logs(server, since): Promise<LogLine[]> {
    const lines = await craftyLogs(id(server));
    const states = (g.__craftyLogState ??= new Map<string, LogState>());
    const st = states.get(server.id) ?? { lines: [], buffer: [], lastTs: 0 };
    for (const text of newLines(st.lines, lines)) {
      st.lastTs = Math.max(Date.now(), st.lastTs + 1);
      st.buffer.push({ ts: st.lastTs, text, level: classifyLine(text) });
    }
    st.lines = lines;
    st.buffer = st.buffer.slice(-500);
    states.set(server.id, st);
    return st.buffer.filter((l) => l.ts > since);
  },
  async command(server, command) {
    await craftyCommand(id(server), command.replace(/^\//, ""));
  },
  async applyStartup() {},
  async destroy() {
    // The Crafty server itself is never deleted from this panel — only unlinked.
  },
};

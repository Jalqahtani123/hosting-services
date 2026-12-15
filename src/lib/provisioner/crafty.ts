import { craftyNodeLabel, createDedicatedCraftyServer, deleteCraftyServer, getCraftyServerLogs, getCraftyServerStats, sendCraftyConsoleCommand, sendCraftyPowerAction, updateCraftyServerConfig } from "../crafty";
import { toCraftyPowerAction } from "../crafty-payload";
import { isCustomerPort } from "../ports";
import { newLines } from "../crafty-parse";
import { classifyLine, ProvisionerError, type LogLine, type ProvisionerAdapter, type ServerWithNode, type Telemetry } from "./types";

/**
 * Crafty Controller backend.
 *  - Panel-provisioned servers (craftyNodeId set): created, reconfigured and deleted by this panel (one dedicated Crafty server per customer).
 *  - Linked servers (craftyNodeId null): already existed in Crafty and were attached from Admin → Crafty monitor — never deleted from here.
 */

type LogState = { lines: string[]; buffer: LogLine[]; lastTs: number };
const g = globalThis as unknown as { __craftyLogState?: Map<string, LogState> };

function id(server: ServerWithNode): string {
  if (!server.craftyId) throw new ProvisionerError("This server is not linked to its game host yet — please contact support");
  return server.craftyId;
}

export const craftyAdapter: ProvisionerAdapter = {
  kind: "CRAFTY",
  async install(server) {
    if (server.craftyId) return { craftyId: server.craftyId, craftyNodeId: server.craftyNodeId };
    if (!server.port) throw new ProvisionerError("No customer port was allocated for this server");
    const craftyId = await createDedicatedCraftyServer({
      serverId: server.id,
      name: server.name,
      subdomain: server.subdomain,
      port: server.port,
      bedrockPort: server.bedrockPort,
      ramGb: server.ramGb,
      vcpuCount: server.vcpuCount,
      maxPlayers: server.maxPlayers,
      software: server.software,
      version: server.version,
    });
    return { craftyId, craftyNodeId: craftyNodeLabel() };
  },
  async power(server, action) {
    await sendCraftyPowerAction(id(server), toCraftyPowerAction(action));
    return action === "start" || action === "restart" ? "STARTING" : "STOPPED";
  },
  async telemetry(server): Promise<Telemetry> {
    const s = await getCraftyServerStats(id(server));
    return {
      status: s.running ? "RUNNING" : "STOPPED",
      cpuPercent: s.cpuPercent,
      memoryMb: s.memUsedMb,
      memoryLimitMb: server.ramGb * 1024,
      tps: null,
      players: s.onlinePlayers,
      maxPlayers: s.maxPlayers,
      playerNames: s.playerList,
      uptimeSec: s.uptimeSeconds,
      diskMb: null,
      netRxBytes: null,
      netTxBytes: null,
      at: Date.now(),
    };
  },
  async logs(server, since): Promise<LogLine[]> {
    const lines = await getCraftyServerLogs(id(server));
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
    await sendCraftyConsoleCommand(id(server), command.replace(/^\//, ""));
  },
  async applyStartup(server) {
    await updateCraftyServerConfig(id(server), { ramGb: server.ramGb, vcpuCount: server.vcpuCount, maxPlayers: server.maxPlayers, ...(server.port ? { port: server.port } : {}) });
  },
  async destroy(server) {
    // Only servers this panel created, and only inside the customer pool. Linked (migrated) servers are never deleted.
    if (!server.craftyNodeId || !server.craftyId || !server.port || !isCustomerPort(server.port)) return;
    await deleteCraftyServer(server.craftyId);
  },
};

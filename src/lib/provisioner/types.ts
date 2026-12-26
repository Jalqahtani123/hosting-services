import type { Node, ProvisionerKind, Server, ServerPreset, ServerStatus } from "@prisma/client";

export type PowerAction = "start" | "stop" | "restart" | "kill";

export type LogLevel = "info" | "warn" | "error" | "cmd" | "chat" | "system";

export type LogLine = { ts: number; text: string; level: LogLevel };

export type Telemetry = {
  status: ServerStatus;
  cpuPercent: number;
  memoryMb: number;
  memoryLimitMb: number;
  tps: number | null;
  players: number;
  maxPlayers: number;
  playerNames: string[];
  uptimeSec: number;
  /** Disk used by the server folder (MB), when the backend can tell */
  diskMb: number | null;
  /** Cumulative network counters — the browser turns them into KB/s */
  netRxBytes: number | null;
  netTxBytes: number | null;
  at: number;
  /** The runtime stopped the server for using more memory than it is allowed (Docker OOMKilled); only set while it is stopped */
  oomKilled?: boolean;
};

export function emptyTelemetry(status: Telemetry["status"], ramGb: number): Telemetry {
  return { status, cpuPercent: 0, memoryMb: 0, memoryLimitMb: ramGb * 1024, tps: null, players: 0, maxPlayers: 0, playerNames: [], uptimeSec: 0, diskMb: null, netRxBytes: null, netTxBytes: null, at: Date.now() };
}

export type ServerWithNode = Server & { node: Node | null; preset?: ServerPreset | null };

export type InstallResult = {
  containerId?: string | null;
  pterodactylId?: string | null;
  pterodactylUuid?: string | null;
  numericIp?: string | null;
  craftyId?: string | null;
  craftyNodeId?: string | null;
  port?: number | null;
};

export interface ProvisionerAdapter {
  readonly kind: ProvisionerKind;
  /** Create the underlying server (container / panel server). Files are already prepared for local modes. */
  install(server: ServerWithNode): Promise<InstallResult>;
  /** Execute a power action and return the resulting status. */
  power(server: ServerWithNode, action: PowerAction): Promise<ServerStatus>;
  telemetry(server: ServerWithNode): Promise<Telemetry>;
  /** Log lines with ts > since (ms epoch). */
  logs(server: ServerWithNode, since: number): Promise<LogLine[]>;
  /** Runs a console command. Adapters that can see the command's own output (RCON) return it; the others resolve with nothing and the reply only appears in the log. */
  command(server: ServerWithNode, command: string): Promise<string | void>;
  /** Re-create the runtime so new RAM / JVM / version settings take effect (data is kept). */
  applyStartup(server: ServerWithNode): Promise<InstallResult | void>;
  destroy(server: ServerWithNode): Promise<void>;
}

export function classifyLine(text: string): LogLevel {
  if (/^>\s/.test(text)) return "cmd";
  if (/\b(ERROR|SEVERE|FATAL)\b|Exception/.test(text)) return "error";
  if (/\bWARN(ING)?\b/.test(text)) return "warn";
  if (/<[^>]{1,16}>\s/.test(text)) return "chat";
  if (/^\[panel\]/.test(text)) return "system";
  return "info";
}

export class ProvisionerError extends Error {}

import { ProvisionerError, type ProvisionerAdapter, type Telemetry } from "./types";

/** Imported servers that are managed outside this panel: listed, billed and assigned, but not controlled. */
export const externalAdapter: ProvisionerAdapter = {
  kind: "EXTERNAL",
  async install() {
    return {};
  },
  async power() {
    throw new ProvisionerError("This server is managed externally — power controls are unavailable. Link a Docker container or Pterodactyl ID to control it.");
  },
  async telemetry(server): Promise<Telemetry> {
    return { status: server.status, cpuPercent: 0, memoryMb: 0, memoryLimitMb: server.ramGb * 1024, tps: null, players: 0, maxPlayers: 0, uptimeSec: 0, at: Date.now() };
  },
  async logs() {
    return [];
  },
  async command() {
    throw new ProvisionerError("This server is managed externally — console is unavailable.");
  },
  async applyStartup() {},
  async destroy() {},
};

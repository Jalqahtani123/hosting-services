import { emptyTelemetry, ProvisionerError, type ProvisionerAdapter, type Telemetry } from "./types";

/** Imported servers that are managed outside this panel: listed, billed and assigned, but not controlled. */
export const externalAdapter: ProvisionerAdapter = {
  kind: "EXTERNAL",
  async install() {
    return {};
  },
  async power() {
    throw new ProvisionerError("This server is managed outside the panel, so Start, Stop and Restart are not available here. Ask an admin to connect it.");
  },
  async telemetry(server): Promise<Telemetry> {
    return emptyTelemetry(server.status, server.ramGb);
  },
  async logs() {
    return [];
  },
  async command() {
    throw new ProvisionerError("This server is managed externally, console is unavailable.");
  },
  async applyStartup() {},
  async destroy() {},
};

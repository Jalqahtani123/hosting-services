import "server-only";
import type { ProvisionerKind } from "@prisma/client";
import { mockAdapter } from "./provisioner/mock";
import { dockerAdapter } from "./provisioner/docker";
import { pterodactylAdapter } from "./provisioner/pterodactyl";
import { externalAdapter } from "./provisioner/external";
import { craftyAdapter } from "./provisioner/crafty";
import type { ProvisionerAdapter } from "./provisioner/types";

export * from "./provisioner/types";

/**
 * Hybrid provisioner.
 *   PROVISIONER_MODE=mock        → simulated lifecycle, telemetry & console (instant testing)
 *   PROVISIONER_MODE=docker      → real itzg/minecraft-server containers via the Docker Engine API
 *   PROVISIONER_MODE=pterodactyl → remote Pterodactyl / Pelican panel nodes
 * The mode is the default for the local node; each Node (and each Server) records which backend manages it.
 */
export function defaultProvisionerKind(): ProvisionerKind {
  switch ((process.env.PROVISIONER_MODE ?? "mock").toLowerCase()) {
    case "docker":
      return "DOCKER";
    case "pterodactyl":
    case "pelican":
      return "PTERODACTYL";
    default:
      return "MOCK";
  }
}

export function getProvisioner(kind: ProvisionerKind): ProvisionerAdapter {
  switch (kind) {
    case "DOCKER":
      return dockerAdapter;
    case "PTERODACTYL":
      return pterodactylAdapter;
    case "EXTERNAL":
      return externalAdapter;
    case "CRAFTY":
      return craftyAdapter;
    default:
      return mockAdapter;
  }
}

/** Local modes keep server files on this host (bind-mounted into containers). */
export function usesLocalFiles(kind: ProvisionerKind): boolean {
  return kind === "MOCK" || kind === "DOCKER";
}

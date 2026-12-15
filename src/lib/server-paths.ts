import path from "node:path";
import { CONTAINER_PREFIX, folderNameForSlug } from "./server-slug";
import { hostServersRoot, serversRoot } from "./paths";

/**
 * THE resolver for where a server lives. Everything that touches a server's folder or container (files, backups,
 * NBT editor, properties, logs, SFTP, presets, imports, the Docker provisioner) goes through here.
 *   new servers   → <SERVERS_DATA_DIR>/customer_<slug>/  and container driftpvp_customer_<slug>
 *   legacy servers (no slug) → <SERVERS_DATA_DIR>/<server.id>/ and container mc-<server.id>
 */
export type ServerPathInput = { id: string; slug?: string | null };

export type ServerPaths = {
  folderName: string;
  /** Directory as seen by the panel process. */
  dataDir: string;
  /** Same directory as the Docker daemon sees it (bind-mount source). */
  hostDataDir: string;
  containerName: string;
};

export function resolveServerPaths(server: ServerPathInput): ServerPaths {
  const folderName = server.slug ? folderNameForSlug(server.slug) : server.id;
  return {
    folderName,
    dataDir: path.join(serversRoot(), folderName),
    hostDataDir: path.posix.join(hostServersRoot(), folderName),
    containerName: server.slug ? `${CONTAINER_PREFIX}${server.slug}` : `mc-${server.id}`,
  };
}

export function serverFolderName(server: ServerPathInput): string {
  return resolveServerPaths(server).folderName;
}

export function serverDataDir(server: ServerPathInput): string {
  return resolveServerPaths(server).dataDir;
}

export function serverContainerName(server: ServerPathInput): string {
  return resolveServerPaths(server).containerName;
}

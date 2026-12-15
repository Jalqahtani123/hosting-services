import fs from "node:fs";
import path from "node:path";
import { folderNameForSlug } from "./server-slug";

/** Directory (inside the web container) holding every server's files. */
export function serversRoot(): string {
  return path.resolve(process.env.SERVERS_DATA_DIR ?? path.join(process.cwd(), "data", "servers"));
}

/** Directory (inside the web container) holding backup archives. */
export function backupsRoot(): string {
  return path.resolve(process.env.BACKUPS_DATA_DIR ?? path.join(process.cwd(), "data", "backups"));
}

/**
 * Root of the servers folder as the Docker daemon sees it. Containers started through the mounted socket resolve bind
 * sources on the HOST, so the panel container mounts the host folder at the SAME path (SERVERS_DATA_DIR =
 * /DATA/AppData/driftpvp-servers) and this equals serversRoot(). HOST_SERVERS_DIR only needs setting when the two differ.
 */
export function hostServersRoot(): string {
  return process.env.HOST_SERVERS_DIR ?? serversRoot();
}

/** Where archived server folders are parked (inside the servers root, never a valid slug). */
export function archiveRoot(): string {
  return path.join(serversRoot(), "_archived");
}

/** Ticket attachments (top-up receipts). */
export function uploadsRoot(): string {
  return path.resolve(process.env.UPLOADS_DATA_DIR ?? path.join(process.cwd(), "data", "uploads"));
}

type RootServer = { id: string; slug: string | null; provisioner: string; craftyId?: string | null };

/** Crafty's own folder for a server when CRAFTY_SERVERS_DIR is mounted into this container (else null). */
export function craftyLocalDir(craftyId: string | null | undefined): string | null {
  const base = process.env.CRAFTY_SERVERS_DIR?.trim();
  if (!base || !craftyId || !/^[\w-]{1,64}$/.test(craftyId)) return null;
  const dir = path.join(path.resolve(base), craftyId);
  return fs.existsSync(dir) ? dir : null;
}

/** True when this server's files are readable straight from the filesystem (local modes, or Crafty with a mounted servers dir). */
export function hasLocalRoot(server: RootServer): boolean {
  if (server.provisioner === "MOCK" || server.provisioner === "DOCKER") return true;
  return server.provisioner === "CRAFTY" && craftyLocalDir(server.craftyId) !== null;
}

function localDir(server: RootServer): string {
  return path.join(serversRoot(), server.slug ? folderNameForSlug(server.slug) : server.id);
}

/** Filesystem root of a server's files: Crafty's folder for CRAFTY servers (when mounted), else the panel's own data dir. */
export function serverRoot(server: RootServer): string {
  if (server.provisioner === "CRAFTY") return craftyLocalDir(server.craftyId) ?? localDir(server);
  return localDir(server);
}

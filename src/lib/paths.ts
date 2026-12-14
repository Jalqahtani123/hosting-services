import path from "node:path";

/** Directory (inside the web container) holding every server's files. */
export function serversRoot(): string {
  return path.resolve(process.env.SERVERS_DATA_DIR ?? path.join(process.cwd(), "data", "servers"));
}

/** Directory (inside the web container) holding backup archives. */
export function backupsRoot(): string {
  return path.resolve(process.env.BACKUPS_DATA_DIR ?? path.join(process.cwd(), "data", "backups"));
}

export function serverDir(serverId: string): string {
  return path.join(serversRoot(), serverId);
}

/** Same directory as seen by the Docker daemon on the ZimaOS host (used for bind mounts). */
export function hostServerDir(serverId: string): string {
  const hostRoot = process.env.HOST_SERVERS_DIR ?? serversRoot();
  return path.posix.join(hostRoot, serverId);
}

/** Ticket attachments (top-up receipts). */
export function uploadsRoot(): string {
  return path.resolve(process.env.UPLOADS_DATA_DIR ?? path.join(process.cwd(), "data", "uploads"));
}

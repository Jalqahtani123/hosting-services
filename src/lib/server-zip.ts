import "server-only";
import { serversRoot } from "./paths";
import { serverFolderName } from "./server-paths";
import { realServerFolder } from "./server-archive";

/**
 * Whether a live server has a data folder on this host, i.e. whether /api/admin/servers/<id>/download can serve it.
 * Uses the same lookup as the route (the route's own folder check stays the only gate); any error means "no link".
 * Server-side only (touches the filesystem).
 */
export async function serverHasZipFolder(server: Parameters<typeof serverFolderName>[0]): Promise<boolean> {
  try {
    return (await realServerFolder(serversRoot(), serverFolderName(server))) !== null;
  } catch {
    return false;
  }
}

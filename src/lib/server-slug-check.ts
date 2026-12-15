import "server-only";
import { prisma } from "./prisma";
import { serversRoot } from "./paths";
import { listArchivedDirs, archivedNamesForSlug } from "./server-archive";
import { slugFromName } from "./server-slug";

export type SlugCheck = { available: boolean; slug: string; reason?: string };

/**
 * Is this server name usable? Sanitizes it to a slug, then checks reserved words, every existing server row (archived
 * rows keep their slug, so a returning owner's name stays reserved) and leftover folders in _archived/ (account
 * deletions archive the folder but drop the row — those names stay reserved too).
 */
export async function checkServerSlug(name: string, opts: { ownerId?: string | null; excludeServerId?: string } = {}): Promise<SlugCheck> {
  const { slug, error } = slugFromName(name);
  if (error) return { available: false, slug, reason: error };
  const row = await prisma.server.findFirst({
    where: { slug, ...(opts.excludeServerId ? { id: { not: opts.excludeServerId } } : {}) },
    select: { ownerId: true, status: true },
  });
  if (row) {
    if (row.status === "ARCHIVED") {
      return { available: false, slug, reason: row.ownerId === opts.ownerId ? "You have an archived server with this name — ask support to restore it, or pick another name." : "That name is already taken." };
    }
    return { available: false, slug, reason: "That name is already taken." };
  }
  const archived = archivedNamesForSlug(await listArchivedDirs(serversRoot()), slug);
  if (archived.length) return { available: false, slug, reason: "That name is reserved for a previous server — pick another." };
  return { available: true, slug };
}

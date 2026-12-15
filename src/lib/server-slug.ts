/** Pure server-slug rules shared by checkout, the live name check and the archive tooling (unit-tested). */

export const SLUG_MIN = 3;
export const SLUG_MAX = 24;

/** Folder / bookkeeping names that must never become a customer slug. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "archived", "admin", "administrator", "system", "root", "backup", "backups", "tmp", "temp", "data", "null", "undefined", "default",
  "velocity", "lobby", "practice", "boxpvp", "lifesteal", "crafty", "docker", "panel", "proxy", "network", "owner", "staff", "test",
  "driftpvp", "customer", "servers", "server", "uploads", "lost_found",
]);

/**
 * Turns a free-form server name into a slug: lowercase, spaces and hyphens become underscores, every other
 * character is dropped, runs of underscores collapse, edges are trimmed, and the result is cut to SLUG_MAX.
 */
export function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.slice(0, SLUG_MAX).replace(/_+$/g, "");
}

/** null when the slug is acceptable, else a customer-readable reason. */
export function validateSlug(slug: string): string | null {
  if (slug.length < SLUG_MIN || slug.length > SLUG_MAX) return `Use ${SLUG_MIN}–${SLUG_MAX} letters or numbers in the server name.`;
  if (!/^[a-z0-9_]+$/.test(slug)) return "Use only letters, numbers and spaces in the server name.";
  if (slug.startsWith("_") || slug.endsWith("_")) return "The server name can't start or end with a separator.";
  if (!/[a-z0-9]/.test(slug)) return "The server name needs at least one letter or number.";
  if (RESERVED_SLUGS.has(slug) || slug.startsWith("_")) return "That server name is reserved — pick another.";
  return null;
}

/** Sanitizes then validates in one go. */
export function slugFromName(name: string): { slug: string; error: string | null } {
  const slug = sanitizeSlug(name);
  return { slug, error: validateSlug(slug) };
}

export const CUSTOMER_FOLDER_PREFIX = "customer_";
export const CONTAINER_PREFIX = "driftpvp_customer_";

export function folderNameForSlug(slug: string): string {
  return `${CUSTOMER_FOLDER_PREFIX}${slug}`;
}

export function containerNameForSlug(slug: string): string {
  return `${CONTAINER_PREFIX}${slug}`;
}

/**
 * True when an archived folder name (customer_<slug>_<YYYY-MM-DD>[_<n>]) belongs to this slug. Used to keep archived
 * names reserved for their returning owner.
 */
export function archivedDirMatchesSlug(dirName: string, slug: string): boolean {
  const prefix = `${CUSTOMER_FOLDER_PREFIX}${slug}_`;
  if (!dirName.startsWith(prefix)) return false;
  return /^\d{4}-\d{2}-\d{2}(?:_\d+)?$/.test(dirName.slice(prefix.length));
}

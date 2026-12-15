/** Pure subdomain rules shared by checkout, the panel Domain card and admin edits (unit-tested). */

export const SUBDOMAIN_MIN = 3;
export const SUBDOMAIN_MAX = 24;
export const RENAME_LIMIT = 3;
export const RENAME_WINDOW_MS = 24 * 3_600_000;

export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  "www", "mail", "admin", "administrator", "panel", "api", "play", "mc", "smtp", "imap", "pop", "pop3", "ftp", "sftp", "ssh", "ns", "ns1", "ns2", "ns3",
  "status", "dashboard", "support", "help", "billing", "staff", "root", "test", "dev", "localhost", "servers", "server", "store", "shop", "cdn", "static",
  "assets", "app", "web", "vpn", "dns", "login", "auth", "account", "wallet", "webmail", "autodiscover", "cpanel", "whm", "crafty", "velocity", "bungee",
  "proxy", "lobby", "hub", "practice", "boxpvp", "lifesteal", "bedrock", "java", "driftpvp", "drift", "minecraft",
]);

/** null when the name is acceptable, else a customer-readable reason. `max` lets admin tools keep their longer limit. */
export function validateSubdomain(name: string, max = SUBDOMAIN_MAX): string | null {
  if (name.length < SUBDOMAIN_MIN || name.length > max) return `Use ${SUBDOMAIN_MIN}–${max} characters.`;
  if (!/^[a-z0-9-]+$/.test(name)) return "Use only lowercase letters, numbers and dashes.";
  if (name.startsWith("-") || name.endsWith("-")) return "A name can't start or end with a dash.";
  if (name.slice(2, 4) === "--") return "Two dashes in a row aren't allowed at that position.";
  if (RESERVED_SUBDOMAINS.has(name)) return "That subdomain is reserved.";
  return null;
}

/** Lowercases and strips everything a subdomain can't contain (used while the customer types). */
export function normalizeSubdomainInput(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9-]/g, "");
}

/** Rename quota from prior rename timestamps (epoch ms): max `limit` per rolling `windowMs`. */
export function renameQuota(priorMs: number[], now: number, limit = RENAME_LIMIT, windowMs = RENAME_WINDOW_MS): { allowed: boolean; remaining: number; retryAt: number | null } {
  const recent = priorMs.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  const remaining = Math.max(0, limit - recent.length);
  if (remaining > 0) return { allowed: true, remaining, retryAt: null };
  return { allowed: false, remaining: 0, retryAt: recent[recent.length - limit] + windowMs };
}

export function describeRetry(retryAt: number, now: number): string {
  const mins = Math.max(1, Math.ceil((retryAt - now) / 60_000));
  if (mins >= 120) return `${Math.ceil(mins / 60)} hours`;
  if (mins >= 60) return "1 hour";
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

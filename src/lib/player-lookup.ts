/** Java player lookup helpers (pure, client-safe): name check, UUID formatting and the head image URL. */

/** Skin heads come from one place only, so the host is easy to allow-list and swap. */
export const HEAD_HOST = "https://mc-heads.net/avatar";

/** Java account names are letters, numbers and underscores, 2-16 long (matches the player manager). */
export function isValidMcName(name: string): boolean {
  return /^[A-Za-z0-9_]{2,16}$/.test(name);
}

/** 32 hex characters, or an already dashed UUID -> 32 lowercase hex; anything else -> null. */
export function compactUuid(uuid: string): string | null {
  const t = uuid.trim().toLowerCase();
  if (/^[0-9a-f]{32}$/.test(t)) return t;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(t) ? t.replace(/-/g, "") : null;
}

/** 32 hex -> 8-4-4-4-12 with dashes (lowercase). Already dashed input is normalised; invalid input -> null. */
export function formatUuid(hex: string): string | null {
  const h = compactUuid(hex);
  return h ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : null;
}

/** Face image for a UUID (size clamped to 16-256). Invalid UUID -> null. */
export function skinHeadUrl(uuid: string, size = 64): string | null {
  const h = compactUuid(uuid);
  if (!h) return null;
  const px = Math.min(256, Math.max(16, Math.round(Number.isFinite(size) ? size : 64)));
  return `${HEAD_HOST}/${h}/${px}`;
}

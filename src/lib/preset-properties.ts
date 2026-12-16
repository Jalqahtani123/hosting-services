/** server.properties overrides in a preset: one value per key (pure, unit-tested). Keys are case-insensitive and trimmed. */
export function normalizePropertyKey(key: string): string {
  return key.trim().toLowerCase();
}

/** Adds or replaces a key (never creates a second entry for the same key); an empty key is ignored. */
export function upsertProperty(props: Record<string, string>, key: string, value: string): Record<string, string> {
  const k = normalizePropertyKey(key);
  if (!k) return props;
  const next: Record<string, string> = {};
  for (const [existing, v] of Object.entries(props)) if (normalizePropertyKey(existing) !== k) next[existing] = v;
  next[k] = value;
  return next;
}

/** Collapses duplicate keys (last one wins) so a preset can never hold both `difficulty: normal` and `difficulty: hard`. */
export function normalizeProperties(props: Record<string, string>): Record<string, string> {
  let out: Record<string, string> = {};
  for (const [k, v] of Object.entries(props)) out = upsertProperty(out, k, String(v).replace(/[\r\n]/g, " "));
  return out;
}

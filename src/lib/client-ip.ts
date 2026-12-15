/** Real visitor IP from proxy headers: Cloudflare first, then the first X-Forwarded-For hop, then X-Real-IP. */
type HeaderBag = { get(name: string): string | null } | null | undefined;

const IP_RE = /^[0-9a-f:.]{2,45}$/i;

export function clientIp(h: HeaderBag): string | null {
  if (!h) return null;
  const candidates = [h.get("cf-connecting-ip"), h.get("x-forwarded-for")?.split(",")[0], h.get("x-real-ip")];
  for (const c of candidates) {
    const v = c?.trim().replace(/^::ffff:/i, "");
    if (v && IP_RE.test(v)) return v;
  }
  return null;
}

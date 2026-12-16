/** Friendly label for a session IP: private / Docker / LAN addresses collapse to one clean label (pure, unit-tested). */
export function isPrivateIp(ip: string): boolean {
  const v = ip.trim().replace(/^::ffff:/i, "").toLowerCase();
  if (v === "::1" || v === "localhost") return true;
  if (/^(fc|fd)[0-9a-f]{2}:/.test(v) || /^fe80:/.test(v)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(v);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}

export function ipLabel(ip: string | null | undefined): string {
  if (!ip) return "Unknown location";
  return isPrivateIp(ip) ? "Local / Private Network" : ip;
}

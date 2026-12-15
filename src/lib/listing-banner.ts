/** Directory banner URL validation (https only). Returns the cleaned URL, null for "no banner", or an error string. */
export function parseBannerUrl(raw: string): { url: string | null; error?: string } {
  const v = raw.trim();
  if (!v) return { url: null };
  if (v.length > 300) return { url: null, error: "Banner URL is too long (max 300 characters)" };
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { url: null, error: "Enter a full https:// image link" };
  }
  if (u.protocol !== "https:") return { url: null, error: "Banner images must use https://" };
  if (u.username || u.password) return { url: null, error: "Banner URL must not contain credentials" };
  return { url: u.toString() };
}

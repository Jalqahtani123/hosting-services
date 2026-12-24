/**
 * Baseline security headers for every response the middleware handles. Pure and edge-safe.
 *
 * No Content-Security-Policy on purpose: Next's inline runtime scripts, inline styles, the console
 * WebSocket/streams and Cloudflare would all need a nonce/allow-list design first (separate step).
 */
import { configuredOrigin, originFromHeaders } from "./origin";

type HeaderBag = { get(name: string): string | null };

// Features the app never uses are disabled; clipboard-write (copy buttons) and fullscreen (console toggle) stay for our own origin.
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "clipboard-write=(self)",
  "fullscreen=(self)",
].join(", ");

export function securityHeaders({ isHttps }: { isHttps: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    // The site never embeds its own pages in a frame; SAMEORIGIN keeps same-origin embeds possible.
    "X-Frame-Options": "SAMEORIGIN",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
  };
  // HSTS only over HTTPS so plain-HTTP LAN access (http://<lan-ip>:3084) is never pinned to HTTPS. No includeSubDomains/preload.
  if (isHttps) headers["Strict-Transport-Security"] = "max-age=31536000";
  return headers;
}

/** True when the browser reached us over HTTPS (x-forwarded-proto, the public https host, or an https request URL). */
export function requestIsHttps(headers: HeaderBag, url: { protocol: string }): boolean {
  if (url.protocol === "https:") return true;
  return !!originFromHeaders(headers, configuredOrigin())?.startsWith("https://");
}

/** Copies the security headers onto a response (mutates and returns it). */
export function applySecurityHeaders<T extends Response>(res: T, isHttps: boolean): T {
  for (const [k, v] of Object.entries(securityHeaders({ isHttps }))) res.headers.set(k, v);
  return res;
}

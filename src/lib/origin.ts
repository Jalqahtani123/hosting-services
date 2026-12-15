/**
 * Where is the browser? Builds the public origin of the current request so redirects,
 * Auth.js URLs and payment return URLs stay on the host the visitor actually used —
 * e.g. https://servers.driftpvp.fun (Cloudflare Tunnel) or http://192.168.100.236:3084 (LAN) —
 * instead of the container's internal http://localhost:3000.
 *
 * Edge-safe and pure (used by middleware, route handlers, server actions and unit tests).
 */

type HeaderBag = { get(name: string): string | null } | null | undefined;

// host or host:port — letters, digits, dots, hyphens, or a bracketed IPv6 literal. Anything else is ignored.
const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

function first(v: string | null | undefined): string | null {
  const s = v?.split(",")[0]?.trim();
  return s ? s : null;
}

/**
 * Origin from `x-forwarded-proto` + `x-forwarded-host` (or `host`); null when the headers carry no usable host.
 * Without a proto header the request is plain http (the Node server only speaks HTTP) — except when the host is
 * the configured public URL's host and that URL is https (e.g. servers.driftpvp.fun behind the tunnel).
 */
export function originFromHeaders(h: HeaderBag, publicOrigin?: string | null): string | null {
  if (!h) return null;
  const host = first(h.get("x-forwarded-host")) ?? first(h.get("host"));
  if (!host || !HOST_RE.test(host)) return null;
  const p = first(h.get("x-forwarded-proto"))?.toLowerCase().replace(/:$/, "");
  let proto: "http" | "https" = p === "https" ? "https" : "http";
  if (!p && publicOrigin) {
    try {
      const pub = new URL(publicOrigin);
      if (pub.protocol === "https:" && pub.host.toLowerCase() === host.toLowerCase()) proto = "https";
    } catch {
      /* ignore */
    }
  }
  return `${proto}://${host.toLowerCase()}`;
}

/** The configured public URL (AUTH_URL, kept by auth-env.ts as AUTH_PUBLIC_URL; or APP_URL), as an origin. */
export function configuredOrigin(env: Record<string, string | undefined> = process.env): string | null {
  for (const v of [env.AUTH_PUBLIC_URL, env.AUTH_URL, env.NEXTAUTH_URL, env.APP_URL]) {
    if (!v?.trim()) continue;
    try {
      return new URL(v.trim()).origin;
    } catch {
      /* ignore malformed values */
    }
  }
  return null;
}

/**
 * Public origin for the current request. Falls back to AUTH_URL only when there are no request
 * headers (background jobs); returns "" when nothing is known, so callers can emit relative links.
 */
export function getRequestOrigin(h?: HeaderBag, env?: Record<string, string | undefined>): string {
  const configured = configuredOrigin(env);
  const fromHeaders = originFromHeaders(h, configured);
  // A proxy that rewrites Host to the container/loopback address (localhost:3000, 127.0.0.1:3084, 0.0.0.0) must not
  // leak that internal origin into redirects: use the configured public URL instead when it is a real (non-loopback) one.
  if (fromHeaders && configured && isLoopbackOrigin(fromHeaders) && !isLoopbackOrigin(configured)) return configured;
  return fromHeaders ?? configured ?? "";
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === "localhost" || host === "0.0.0.0" || host === "[::1]" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}

/** Absolute URL for `path` on the request's own origin (path must start with "/"). */
export function absoluteUrl(path: string, h?: HeaderBag, fallbackBase?: string): URL {
  const base = getRequestOrigin(h) || fallbackBase || "http://localhost";
  return new URL(path.startsWith("/") ? path : `/${path}`, base);
}

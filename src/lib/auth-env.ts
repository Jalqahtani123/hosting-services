/**
 * Auth.js treats AUTH_URL / NEXTAUTH_URL as a hard override: every auth request, redirect,
 * OAuth redirect_uri and callback-url cookie is forced onto that one origin. That breaks a panel
 * reached through several hosts (LAN IP:3084 and the Cloudflare Tunnel domain) and, with a stale
 * default, sends people to localhost.
 *
 * Imported before NextAuth() is created (auth.config.ts), this keeps the value as AUTH_PUBLIC_URL —
 * used only as a fallback when there is no request (see lib/origin.ts) — and hides it from Auth.js,
 * which then derives every URL from the request (trustHost: true).
 */
try {
  const env = process.env as Record<string, string | undefined>;
  const url = (env.AUTH_URL ?? env.NEXTAUTH_URL ?? "").trim();
  if (url && !env.AUTH_PUBLIC_URL) env.AUTH_PUBLIC_URL = url;
  delete env.AUTH_URL;
  delete env.NEXTAUTH_URL;
} catch {
  /* read-only env (should not happen) — origin helper still builds redirects from headers */
}

export {};

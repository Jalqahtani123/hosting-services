/** Auth.js session cookie names (pure, edge/client safe): plain, `__Secure-` and chunked `.0` / `.1` variants. */
export const SESSION_COOKIE = /(^|[.-])(authjs|next-auth)\.session-token(\.\d+)?$/;

export type CookieClear = { name: string; value: ""; options: { path: "/"; maxAge: 0; httpOnly: true; sameSite: "lax"; secure: boolean } };

/**
 * Expiry instructions for every session cookie in `names`. The flags mirror how Auth.js sets them (path `/`, HttpOnly,
 * SameSite=Lax, Secure for `__Secure-` cookies) so the browser accepts the expiry and the cookie really disappears.
 */
export function sessionCookieClears(names: readonly string[]): CookieClear[] {
  return [...new Set(names)]
    .filter((n) => SESSION_COOKIE.test(n))
    .map((name) => ({ name, value: "" as const, options: { path: "/" as const, maxAge: 0 as const, httpOnly: true as const, sameSite: "lax" as const, secure: name.startsWith("__Secure-") } }));
}

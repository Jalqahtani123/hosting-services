/** Storefront route consolidation (pure, unit-tested). /order and /deploy no longer render their own page. */
type SP = Record<string, string | string[] | undefined>;

export function queryOf(sp: SP): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) u.append(k, x);
  const s = u.toString();
  return s ? `?${s}` : "";
}

/** A fixed plan goes to /plans; everything else (RAM slider links, game presets, bare /order) goes to the custom builder. */
export function orderRedirectTarget(sp: SP): string {
  const fixed = sp.plan !== undefined || sp.package !== undefined;
  return `${fixed ? "/plans" : "/configure"}${queryOf(sp)}`;
}

export const STORE_NAV = [
  { href: "/", key: "nav.home" },
  { href: "/plans", key: "nav.plansBuilder" },
  { href: "/status", key: "nav.status" },
] as const;

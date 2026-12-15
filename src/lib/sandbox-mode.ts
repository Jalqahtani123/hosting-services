/**
 * Sandbox / Demo Mode detection. Pure (takes the env), so it is unit-testable and safe in server components.
 *  - DEMO_MODE (SEED_DEMO is an alias): "true"/"1" = on, "false"/"0" = off, and an explicit value always wins.
 *  - Unset: on when a Stripe test key or the SkipCash sandbox URL is configured.
 *  - The Admin "Disable Demo Mode & Clean Up" button stores demoDisabled in the database, which beats everything above.
 */
type Env = Record<string, string | undefined>;

const TRUE = new Set(["true", "1", "yes", "on"]);
const FALSE = new Set(["false", "0", "no", "off"]);

/** true / false when DEMO_MODE (or SEED_DEMO) is set explicitly, null when it is not. */
export function demoModeFlag(env: Env): boolean | null {
  for (const key of ["DEMO_MODE", "SEED_DEMO"]) {
    const v = (env[key] ?? "").trim().toLowerCase();
    if (TRUE.has(v)) return true;
    if (FALSE.has(v)) return false;
  }
  return null;
}

export function hasTestKeys(env: Env): boolean {
  return (env.STRIPE_SECRET_KEY ?? "").trim().startsWith("sk_test_") || (env.SKIPCASH_API_URL ?? "").toLowerCase().includes("skipcashtest");
}

export function isSandboxMode(env: Env): boolean {
  const flag = demoModeFlag(env);
  return flag !== null ? flag : hasTestKeys(env);
}

/** Final state: the database override (set by the Admin button) wins over the environment. */
export function isDemoActive(env: Env, demoDisabled: boolean): boolean {
  return !demoDisabled && isSandboxMode(env);
}

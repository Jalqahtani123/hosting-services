/** Public-IP defaults and the "repair a stale node IP" rule (pure — unit-tested, also used by prisma/seed-core.ts). */

export const DEFAULT_PUBLIC_IP = "130.94.60.160";

/** Values the primary node may carry from older installs / unset env; only these are ever overwritten automatically. */
export const STALE_NODE_IPS: readonly string[] = ["", "127.0.0.1", "204.40.203.20"];

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

/** The IP the panel should advertise: PUBLIC_IP when it is a valid IPv4, else the DriftPVP default. */
export function desiredPublicIp(envValue: string | undefined | null): string {
  const v = (envValue ?? "").trim();
  return IPV4.test(v) ? v : DEFAULT_PUBLIC_IP;
}

/** True when the stored node IP is unset or a known stale placeholder (an admin-chosen different IP is left alone). */
export function isStaleNodeIp(current: string | null | undefined): boolean {
  if (current === null || current === undefined) return true;
  return STALE_NODE_IPS.includes(current.trim());
}

/** The IP to write to the node, or null when it must not be touched. */
export function repairedNodeIp(current: string | null | undefined, envValue: string | undefined | null): string | null {
  if (!isStaleNodeIp(current)) return null;
  const next = desiredPublicIp(envValue);
  return next === (current ?? "").trim() ? null : next;
}

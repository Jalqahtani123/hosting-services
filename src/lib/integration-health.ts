/** Pure reducer: raw probe results → green / amber / red pill with a tooltip. */

export type Health = "green" | "amber" | "red";

export type Probe = {
  /** Whether the integration is configured (env vars present). */
  configured: boolean;
  /** When configured: did the live check succeed? undefined = no live check exists. */
  reachable?: boolean;
  latencyMs?: number | null;
  error?: string | null;
  /** If true, being unconfigured is a failure (red) instead of optional (amber). */
  required?: boolean;
  /** Slow threshold in ms; slower than this → amber. */
  slowMs?: number;
};

export type Pill = { status: Health; label: string; tooltip: string };

export function reduceHealth(name: string, p: Probe): Pill {
  if (!p.configured) {
    return p.required
      ? { status: "red", label: `${name} missing`, tooltip: `${name} is required but not configured.` }
      : { status: "amber", label: `${name} off`, tooltip: `${name} is not configured — optional, the panel works without it.` };
  }
  if (p.reachable === undefined) return { status: "green", label: `${name} on`, tooltip: `${name} is configured.` };
  if (!p.reachable) return { status: "red", label: `${name} down`, tooltip: `${name} is configured but not reachable${p.error ? `: ${p.error}` : "."}` };
  const slow = p.slowMs ?? 1500;
  if (typeof p.latencyMs === "number" && p.latencyMs > slow) return { status: "amber", label: `${name} slow`, tooltip: `${name} answered in ${Math.round(p.latencyMs)} ms (slower than ${slow} ms).` };
  const ms = typeof p.latencyMs === "number" ? ` (${Math.round(p.latencyMs)} ms)` : "";
  return { status: "green", label: `${name} ok`, tooltip: `${name} is healthy${ms}.` };
}

/** Overall worst status of a list of pills. */
export function worstHealth(pills: Pill[]): Health {
  return pills.some((p) => p.status === "red") ? "red" : pills.some((p) => p.status === "amber") ? "amber" : "green";
}

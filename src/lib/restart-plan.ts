/** Smart restart plan (pure): which in-game messages go out and when, before the world is saved and the server restarts. */

export type RestartStep = { /** seconds after the countdown starts */ atSeconds: number; command: string };

export const DEFAULT_WARNING_SECONDS = 30;
export const MIN_WARNING_SECONDS = 5;
export const MAX_WARNING_SECONDS = 300;
/** Pause after save-all so the world is written before the restart. */
export const SAVE_SETTLE_MS = 3000;

/** Whole seconds inside 5-300; anything else (NaN, text, huge) falls back to the default or the nearest limit. */
export function clampWarning(seconds: unknown): number {
  const n = Math.floor(Number(seconds));
  if (!Number.isFinite(n)) return DEFAULT_WARNING_SECONDS;
  return Math.min(MAX_WARNING_SECONDS, Math.max(MIN_WARNING_SECONDS, n));
}

/**
 * Warnings at N, N/2, 10 and 5 seconds left (each only once, never below 5), then `save-all` when the time is up.
 * The restart itself is done by the caller after the last step plus SAVE_SETTLE_MS.
 */
export function restartSteps(seconds: number): RestartStep[] {
  const total = clampWarning(seconds);
  const marks = [...new Set([total, Math.floor(total / 2), 10, 5].filter((m) => m <= total && m >= MIN_WARNING_SECONDS))].sort((a, b) => b - a);
  return [
    ...marks.map((left) => ({ atSeconds: total - left, command: `say Server restarting in ${left} seconds` })),
    { atSeconds: total, command: "save-all" },
  ];
}

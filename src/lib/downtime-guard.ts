import fs from "node:fs";
import path from "node:path";

/**
 * Downtime protection. The scheduler writes a heartbeat on every tick. When the next tick finds the heartbeat
 * older than the outage threshold, the website was down (restart, update, crash), so every automatic shutdown
 * (grace entry, deletion for non-payment, scheduled STOP) is paused for a grace window after recovery.
 * State lives in a tiny JSON file so it works even when PostgreSQL is the thing that was down.
 */

export type GuardState = { lastBeat: number; graceUntil: number };

export type GuardConfig = { outageMs: number; graceMs: number };

const MINUTE = 60_000;
const HOUR = 3_600_000;

export function guardConfig(env: Record<string, string | undefined> = process.env): GuardConfig {
  const hours = Number(env.DOWNTIME_GRACE_HOURS);
  const minutes = Number(env.DOWNTIME_OUTAGE_MINUTES);
  return {
    graceMs: Number.isFinite(hours) && env.DOWNTIME_GRACE_HOURS !== undefined && env.DOWNTIME_GRACE_HOURS !== "" ? Math.max(0, hours) * HOUR : 6 * HOUR,
    outageMs: Number.isFinite(minutes) && minutes > 0 ? minutes * MINUTE : 5 * MINUTE,
  };
}

/** Pure: the next state after a heartbeat at `now`. A fresh install (no previous beat) never starts a grace window. */
export function nextState(prev: GuardState | null, now: number, cfg: GuardConfig): GuardState {
  const graceUntil = prev?.graceUntil ?? 0;
  if (prev && prev.lastBeat > 0 && now - prev.lastBeat > cfg.outageMs) {
    return { lastBeat: now, graceUntil: Math.max(graceUntil, now + cfg.graceMs) };
  }
  return { lastBeat: now, graceUntil };
}

export function isPaused(state: GuardState | null, now: number): boolean {
  return !!state && state.graceUntil > now;
}

export function stateFile(env: Record<string, string | undefined> = process.env): string {
  return env.DOWNTIME_STATE_FILE || path.join(env.UPLOADS_DATA_DIR || path.join(process.cwd(), "uploads"), "downtime-guard.json");
}

export function readState(file = stateFile()): GuardState | null {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<GuardState>;
    if (typeof j.lastBeat === "number" && typeof j.graceUntil === "number") return { lastBeat: j.lastBeat, graceUntil: j.graceUntil };
  } catch {
    /* no file yet */
  }
  return null;
}

function writeState(state: GuardState, file: string) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  } catch (err) {
    console.error("[downtime-guard] could not write state", err);
  }
}

/** Called at the start of every scheduler tick. Returns the state after the beat. */
export function heartbeat(now = Date.now(), file = stateFile(), cfg = guardConfig()): GuardState {
  const prev = readState(file);
  const next = nextState(prev, now, cfg);
  if (next.graceUntil > (prev?.graceUntil ?? 0) && next.graceUntil > now) {
    console.warn(`[downtime-guard] website was offline for ${Math.round((now - (prev?.lastBeat ?? now)) / MINUTE)} min, automatic shutdowns paused until ${new Date(next.graceUntil).toISOString()}`);
  }
  writeState(next, file);
  return next;
}

/** True while automatic shutdowns must not run. Fails safe: an unreadable state file never blocks, but a recent one always does. */
export function shutdownsPaused(now = Date.now(), file = stateFile()): boolean {
  return isPaused(readState(file), now);
}

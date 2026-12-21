/** Pure helpers for the live ticket thread (client + server safe, unit-tested). */

export type ThreadMessage = { id: string; body: string; isStaff: boolean; createdAt: string; author: string };

/** Appends `extra` messages that `base` does not already hold (matched by id), keeping chronological order. */
export function mergeMessages<T extends { id: string; createdAt: string }>(base: T[], extra: T[]): T[] {
  if (!extra.length) return base;
  const seen = new Set(base.map((m) => m.id));
  const added = extra.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  if (!added.length) return base;
  return [...base, ...added].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

/** ISO timestamp of the newest message, or null for an empty thread. */
export function latestCreatedAt(messages: { createdAt: string }[]): string | null {
  let best: string | null = null;
  for (const m of messages) if (!best || m.createdAt > best) best = m.createdAt;
  return best;
}

export const POLL_ACTIVE_MS = 3_000;
export const POLL_IDLE_MS = 10_000;
export const POLL_HIDDEN_MS = 30_000;
/** After this many empty polls in a row (about two minutes) the thread is considered idle. */
export const POLL_IDLE_AFTER = 40;

/** Delay before the next light poll: fast while the conversation is live, slower when idle, slowest in a background tab. */
export function nextPollDelay(emptyPolls: number, hidden: boolean): number {
  if (hidden) return POLL_HIDDEN_MS;
  return emptyPolls >= POLL_IDLE_AFTER ? POLL_IDLE_MS : POLL_ACTIVE_MS;
}

/** A locally shown reply that the server has not confirmed yet. */
export type PendingReply = { tempId: string; body: string; state: "sending" | "failed"; error?: string };

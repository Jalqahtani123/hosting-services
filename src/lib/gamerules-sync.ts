/**
 * The read / set / confirm loop of the Game rules card, free of React so it can be tested with fake dependencies.
 * Answers come from the command's own output when the runtime returns it (RCON); otherwise from the console log,
 * where only lines that appeared after the command was sent are considered.
 */
import {
  GAMERULE_ERR, parseGameruleLine, replyValue, ruleNames, type GameRule, type RuleAnswer, type RuleEvent, type RuleFamily, type RuleState, type RuleValue,
} from "./gamerules";

export type ConsoleLine = { ts: number; text: string };
export type Sent = { ok: true; data?: RuleAnswer } | { ok: false; error: string };

export type SyncDeps = {
  query(name: string): Promise<Sent>;
  set(name: string, value: RuleValue): Promise<Sent>;
  /** Console lines newer than the cursor; advances the cursor. */
  readLog(): Promise<ConsoleLine[]>;
  sleep(ms: number): Promise<void>;
  dispatch(ev: RuleEvent): void;
  state(): RuleState;
  onError(message: string): void;
  alive(): boolean;
  /** True until an answer proved the runtime returns command output: then the log is flushed before each command. */
  logMode(): boolean;
  setLogMode(on: boolean): void;
};

/** Log fallback: one look per second, at most this many looks per answer. */
export const LOG_POLL_MS = 1000;
export const LOG_POLL_MAX = 4;

type Outcome = { kind: "value"; value: RuleValue } | { kind: "unknown" } | { kind: "silent" } | { kind: "error"; message: string };

/** Reads the answer to a query that was just sent, from the log lines after it. The newest matching reply wins. */
async function waitInLog(rule: GameRule, name: string, d: SyncDeps): Promise<Outcome> {
  for (let i = 0; i < LOG_POLL_MAX && d.alive(); i++) {
    await d.sleep(LOG_POLL_MS);
    let found: Outcome | null = null;
    for (const line of await d.readLog()) {
      const p = parseGameruleLine(line.text);
      // a nameless error line could belong to anyone typing `gamerule` in the console: it is never evidence about this rule
      if (!p || p.name === null || p.name !== name) continue;
      if (p.kind === "unknown") found = { kind: "unknown" };
      else if (p.kind === "value") {
        const value = replyValue(rule, p.raw);
        if (value !== null) found = { kind: "value", value };
      }
    }
    if (found) return found;
  }
  return { kind: "silent" };
}

/** One send: optionally the set, then always a fresh query (a "now set to" reply never counts as the read-back). */
async function attempt(rule: GameRule, name: string, value: RuleValue | null, d: SyncDeps): Promise<{ out: Outcome; confirmed: boolean }> {
  let confirmed = false;
  if (value !== null) {
    const set = await d.set(name, value);
    if (!set.ok) {
      if (set.error === GAMERULE_ERR.unknown) return { out: { kind: "unknown" }, confirmed };
      return { out: set.error === GAMERULE_ERR.noConfirm ? { kind: "silent" } : { kind: "error", message: set.error }, confirmed };
    }
    confirmed = set.data?.kind === "value";
  }
  const q = await d.query(name);
  if (!q.ok) return { out: { kind: "error", message: q.error }, confirmed };
  d.setLogMode(q.data?.kind === "log");
  if (q.data?.kind === "log") return { out: await waitInLog(rule, name, d), confirmed };
  return { out: q.data ?? { kind: "silent" }, confirmed };
}

/**
 * Reads one rule (`value === null`) or sets it and then reads it back. Switches to the other name family when the server
 * does not know a name, or (`retryOnSilence`) when it stays silent once, and marks the rule unsupported after the last candidate.
 * Never throws: a rejected action ends in the "failed" state.
 */
export async function syncRule(rule: GameRule, family: RuleFamily, retryOnSilence: boolean, value: RuleValue | null, d: SyncDeps): Promise<void> {
  const names = ruleNames(rule, family);
  d.dispatch(value === null ? { type: "read" } : { type: "set", value });
  if (rule.legacyOnly && family === "modern") return d.dispatch({ type: "unknownName" });
  let retried = false;
  try {
    while (d.alive()) {
      const name = names[d.state().nameIdx];
      if (d.logMode()) await d.readLog().catch(() => []); // moves the cursor past everything older than the command we are about to send
      const { out, confirmed } = await attempt(rule, name, value, d);
      if (out.kind === "value") return d.dispatch({ type: "reply", kind: "value", value: out.value });
      if (out.kind === "error") {
        d.dispatch({ type: "sendFailed" });
        return d.onError(out.message);
      }
      if (out.kind === "unknown") {
        d.dispatch({ type: "unknownName" });
        if (d.state().status === "unsupported") return;
        continue;
      }
      // a confirmed set already proved the name works: a silent read-back is just a timeout, never a reason to resend with another name
      if (retryOnSilence && !retried && !confirmed && d.state().nameIdx + 1 < names.length) {
        retried = true;
        d.dispatch({ type: "unknownName" });
        continue;
      }
      return d.dispatch({ type: "timeout" });
    }
  } catch {
    d.dispatch({ type: "sendFailed" });
    d.onError("Request failed");
  }
}


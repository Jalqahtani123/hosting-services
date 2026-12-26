import { nextPollDelay } from "./graph-math";

export type PollerDeps = {
  baseMs: number;
  /** longest wait after repeated failures */
  capMs?: number;
  isHidden: () => boolean;
  /** one request; resolve true on success, false (or throw) on failure */
  run: () => Promise<boolean>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
};

/**
 * The polling loop behind useTelemetry and useHistory, free of React so it can be tested: one request at a time, nothing
 * while the page is hidden (a refresh on return), and a longer wait after each failure.
 */
export function createPoller(d: PollerDeps) {
  let alive = true;
  let inFlight = false;
  let failures = 0;
  let timer: unknown;
  const clear = () => {
    if (timer !== undefined) d.clearTimer(timer);
    timer = undefined;
  };
  const schedule = () => {
    clear();
    if (alive && !d.isHidden()) timer = d.setTimer(() => void tick(), nextPollDelay(d.baseMs, failures, d.capMs));
  };
  const tick = async (): Promise<void> => {
    if (!alive || inFlight || d.isHidden()) return;
    inFlight = true;
    try {
      failures = (await d.run()) ? 0 : failures + 1;
    } catch {
      failures++;
    } finally {
      inFlight = false;
      schedule();
    }
  };
  return {
    start: tick,
    onVisibilityChange() {
      if (d.isHidden()) clear();
      else void tick();
    },
    stop() {
      alive = false;
      clear();
    },
    isAlive: () => alive,
    failures: () => failures,
    inFlight: () => inFlight,
  };
}

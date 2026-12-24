/** Polls `getCurrent()` until it equals `target` (checked immediately, then every `intervalMs`) or `timeoutMs` passes. Resolves true when converged; false on timeout or when `isCancelled()` turns true. */
export function waitForLang(target: string, getCurrent: () => string | null | undefined, opts: { timeoutMs?: number; intervalMs?: number; isCancelled?: () => boolean } = {}): Promise<boolean> {
  const { timeoutMs = 800, intervalMs = 50, isCancelled = () => false } = opts;
  return new Promise((resolve) => {
    let waited = 0;
    const check = () => {
      if (isCancelled()) return resolve(false);
      if (getCurrent() === target) return resolve(true);
      if (waited >= timeoutMs) return resolve(false);
      waited += intervalMs;
      setTimeout(check, intervalMs);
    };
    check();
  });
}

"use client";

import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

/** Keys that already played in this browser session. Remounts (tab switches, navigation back) never replay a count-up. */
const PLAYED = new Set<string>();
const DURATION_MS = 260;

// Layout effects warn on the server in some setups; the server render never runs effects, so fall back to useEffect there.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const subscribeNever = () => () => {};
const NUMBER = /\d[\d,]*(?:\.\d+)?/;

/** The text for a given progress (0..1): the first number inside `text` is scaled, everything else (currency, suffix, grouping, decimals) is kept. */
export function countUpText(text: string, progress: number): string {
  const m = NUMBER.exec(text);
  if (!m) return text;
  const raw = m[0];
  const target = Number(raw.replaceAll(",", ""));
  if (!Number.isFinite(target)) return text;
  const decimals = raw.includes(".") ? raw.length - raw.indexOf(".") - 1 : 0;
  const p = Math.min(1, Math.max(0, progress));
  if (p >= 1) return text;
  const eased = 1 - Math.pow(1 - p, 3);
  let out = (target * eased).toFixed(decimals);
  if (raw.includes(",")) {
    const [int, frac] = out.split(".");
    out = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? `.${frac}` : "");
  }
  return text.slice(0, m.index) + out + text.slice(m.index + raw.length);
}

/**
 * Counts a formatted figure up once, only for components that mount after hydration (client-side navigation), never on a hard load. The server (and the first client render, so hydration matches)
 * always shows the final value; later refreshes that change `value` update it directly and never replay the animation.
 * Skipped entirely under prefers-reduced-motion.
 */
export function CountUp({ value, id }: { value: string; id: string }) {
  const [shown, setShown] = useState<string | null>(null);
  // React's own signal: while hydrating server HTML it reads the server snapshot (true), a fresh client-side mount reads the client snapshot (false). Frozen at the first render, so late or suspended hydration is covered too.
  const hydratingNow = useSyncExternalStore(subscribeNever, () => false, () => true);
  const [hydrating] = useState(hydratingNow);

  useIsoLayoutEffect(() => {
    if (PLAYED.has(id)) return;
    if (hydrating) {
      // mounted as part of the initial hydration of server HTML that already shows the final value: never reset it to 0 (that would flicker)
      PLAYED.add(id);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !NUMBER.test(value)) {
      PLAYED.add(id);
      return;
    }
    let raf = 0;
    const start = performance.now();
    setShown(countUpText(value, 0));
    const tick = (now: number) => {
      const p = (now - start) / DURATION_MS;
      if (p >= 1) {
        PLAYED.add(id);
        return setShown(null);
      }
      setShown(countUpText(value, p));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setShown(null); // an interrupted run (unmount, strict-mode re-run) always settles on the final value
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per mount by design; later value changes must not replay
  }, []);

  return <span className="num tabular-nums" data-countup={id}>{shown ?? value}</span>;
}

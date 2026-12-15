"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type PillBox = { x: number; y: number; w: number; h: number };

/**
 * Measures the element marked `data-pill-active="true"` inside a `position: relative` container so an
 * absolutely-positioned pill can slide to it. Nothing is measured during SSR / first render (box stays null), so there is
 * no hydration mismatch; the first measurement is applied without a transition, later ones animate.
 * Physical left/top offsets are used, which stay correct in RTL.
 */
export function useSlidingPill(activeKey: string): { ref: RefObject<HTMLElement | null>; box: PillBox | null; animate: boolean } {
  const ref = useRef<HTMLElement | null>(null);
  const [box, setBox] = useState<PillBox | null>(null);
  const [animate, setAnimate] = useState(false);

  const measure = useCallback(() => {
    const c = ref.current;
    const el = c?.querySelector<HTMLElement>('[data-pill-active="true"]');
    if (!c || !el) return setBox(null);
    const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    setBox((prev) => (prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next));
  }, []);

  useEffect(() => {
    measure();
    const c = ref.current;
    if (!c) return;
    const frame = requestAnimationFrame(() => setAnimate(true));
    const ro = new ResizeObserver(measure);
    ro.observe(c);
    const el = c.querySelector<HTMLElement>('[data-pill-active="true"]');
    if (el) ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [activeKey, measure]);

  return { ref, box, animate };
}

export function pillStyle(box: PillBox): React.CSSProperties {
  return { left: 0, top: 0, width: box.w, height: box.h, transform: `translate3d(${box.x}px, ${box.y}px, 0)` };
}

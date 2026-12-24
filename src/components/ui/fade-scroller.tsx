"use client";

import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type MutableRefObject, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A horizontally scrolling strip with an edge fade on whichever side still has content, so a tab row never looks clipped.
 * `innerRef` exposes the scrolling element (the sliding pill measures inside it).
 */
export function FadeScroller({
  children,
  className,
  wrapperClassName,
  innerRef,
  ...rest
}: { children: ReactNode; className?: string; wrapperClassName?: string; innerRef?: MutableRefObject<HTMLElement | null> } & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  const el = useRef<HTMLDivElement | null>(null);
  const [edge, setEdge] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const n = el.current;
    if (!n) return;
    const max = n.scrollWidth - n.clientWidth;
    const pos = Math.abs(n.scrollLeft);
    setEdge((p) => (p.start === pos > 4 && p.end === pos < max - 4 ? p : { start: pos > 4, end: pos < max - 4 }));
  }, []);
  useEffect(() => {
    measure();
    const n = el.current;
    if (!n) return;
    const ro = new ResizeObserver(measure);
    ro.observe(n);
    return () => ro.disconnect();
  }, [measure]);
  const setRef = useCallback(
    (n: HTMLDivElement | null) => {
      el.current = n;
      if (innerRef) innerRef.current = n;
    },
    [innerRef],
  );
  return (
    <div className={cn("relative", wrapperClassName)}>
      <div ref={setRef} onScroll={measure} className={className} {...rest}>
        {children}
      </div>
      <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 start-0 w-8 bg-gradient-to-r from-bg-canvas to-transparent transition-opacity rtl:bg-gradient-to-l", edge.start ? "opacity-100" : "opacity-0")} />
      <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 end-0 w-10 bg-gradient-to-l from-bg-canvas to-transparent transition-opacity rtl:bg-gradient-to-r", edge.end ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

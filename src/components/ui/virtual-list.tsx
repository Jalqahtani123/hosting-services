"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";

export type VirtualListHandle = { scrollToBottom: () => void; element: HTMLDivElement | null };

/**
 * Windowed list with measured, variable row heights — renders only what is on screen (+ overscan),
 * so a 10 000-line console scrolls at 60 FPS. Rows are measured with a ResizeObserver.
 */
export const VirtualList = forwardRef(function VirtualList<T>(
  {
    items,
    getKey,
    render,
    estimate = 20,
    overscan = 12,
    className,
    onScroll,
    onClick,
    empty,
    testId,
  }: {
    items: T[];
    getKey: (item: T, index: number) => string;
    render: (item: T, index: number) => ReactNode;
    estimate?: number;
    overscan?: number;
    className?: string;
    onScroll?: (e: UIEvent<HTMLDivElement>) => void;
    onClick?: () => void;
    empty?: ReactNode;
    testId?: string;
  },
  ref: React.Ref<VirtualListHandle>,
) {
  const box = useRef<HTMLDivElement>(null);
  const heights = useRef(new Map<string, number>());
  const [version, setVersion] = useState(0);
  const [view, setView] = useState({ top: 0, height: 600 });
  const frame = useRef<number | null>(null);

  const keys = useMemo(() => items.map((it, i) => getKey(it, i)), [items, getKey]);
  const offsets = useMemo(() => {
    const o = new Float64Array(keys.length + 1);
    for (let i = 0; i < keys.length; i++) o[i + 1] = o[i] + (heights.current.get(keys[i]) ?? estimate);
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, estimate, version]);
  const total = offsets[keys.length];

  // binary search for the first row whose bottom is below `y`
  const find = useCallback(
    (y: number) => {
      let lo = 0;
      let hi = keys.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (offsets[mid + 1] <= y) lo = mid + 1;
        else hi = mid;
      }
      return Math.max(0, lo);
    },
    [offsets, keys.length],
  );
  const start = keys.length ? Math.max(0, find(view.top) - overscan) : 0;
  const end = keys.length ? Math.min(keys.length, find(view.top + view.height) + 1 + overscan) : 0;

  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    observer.current = new ResizeObserver((entries) => {
      let changed = false;
      for (const e of entries) {
        const key = (e.target as HTMLElement).dataset.vkey;
        if (!key) continue;
        const h = Math.round((e.target as HTMLElement).offsetHeight);
        if (h && heights.current.get(key) !== h) {
          heights.current.set(key, h);
          changed = true;
        }
      }
      if (changed) setVersion((v) => v + 1);
    });
    return () => observer.current?.disconnect();
  }, []);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (el) observer.current?.observe(el);
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setView({ top: el.scrollTop, height: el.clientHeight });
    const ro = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      element: box.current,
      scrollToBottom: () => {
        const el = box.current;
        if (el) el.scrollTop = el.scrollHeight;
      },
    }),
    [],
  );

  // forget heights of rows that left the buffer
  useEffect(() => {
    if (heights.current.size > keys.length * 2 + 200) {
      const live = new Set(keys);
      for (const k of heights.current.keys()) if (!live.has(k)) heights.current.delete(k);
    }
  }, [keys]);

  return (
    <div
      ref={box}
      data-testid={testId}
      className={className}
      onClick={onClick}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (frame.current === null)
          frame.current = requestAnimationFrame(() => {
            frame.current = null;
            setView({ top: el.scrollTop, height: el.clientHeight });
          });
        onScroll?.(e);
      }}
    >
      {keys.length === 0 ? (
        empty
      ) : (
        <div style={{ height: total, position: "relative" }}>
          <div style={{ transform: `translateY(${offsets[start]}px)` }}>
            {items.slice(start, end).map((it, i) => (
              <div key={keys[start + i]} data-vkey={keys[start + i]} ref={measure}>
                {render(it, start + i)}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}) as <T>(props: {
  items: T[];
  getKey: (item: T, index: number) => string;
  render: (item: T, index: number) => ReactNode;
  estimate?: number;
  overscan?: number;
  className?: string;
  onScroll?: (e: UIEvent<HTMLDivElement>) => void;
  onClick?: () => void;
  empty?: ReactNode;
  testId?: string;
} & { ref?: React.Ref<VirtualListHandle> }) => ReactNode;

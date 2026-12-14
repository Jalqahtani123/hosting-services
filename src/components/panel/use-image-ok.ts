"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tracks whether an <img> loaded. Also catches errors that happened before hydration
 * (React attaches onError too late for those), so missing server icons fall back cleanly.
 */
export function useImageOk(src: string) {
  const ref = useRef<HTMLImageElement>(null);
  const [ok, setOk] = useState(true);
  useEffect(() => {
    setOk(true);
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setOk(false);
  }, [src]);
  return { ref, ok, onError: () => setOk(false) };
}

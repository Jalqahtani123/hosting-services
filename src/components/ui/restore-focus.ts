"use client";

import { useEffect } from "react";

/** The few element fields the picker reads (so it can be unit-tested with plain objects). */
export type FocusCandidate = { isConnected: boolean; offsetParent: unknown; disabled?: boolean; focus: () => void };

/** First candidate that is still attached, rendered (not display:none) and enabled; never <body>. */
export function pickRestoreTarget<T extends FocusCandidate>(candidates: Array<T | null | undefined>): T | null {
  for (const c of candidates) if (c && c.isConnected && c.offsetParent !== null && !c.disabled) return c;
  return null;
}

/** Selector of the stable Search trigger (header / rail Search button) the palettes fall back to. */
export const PALETTE_TRIGGER_SELECTOR = "[data-palette-trigger]";

/**
 * While `open`, remembers the element that had focus; on close, if focus did not land on a real element (the shared focus trap blurs when it has no restore target),
 * focus goes back to the opener, else to the first visible fallback trigger. Call it AFTER useFocusTrap so its cleanup runs second.
 */
export function useRestorePaletteFocus(open: boolean, fallbackSelectors: string[] = [PALETTE_TRIGGER_SELECTOR]) {
  const key = fallbackSelectors.join("|");
  useEffect(() => {
    if (!open) return;
    const a = document.activeElement as HTMLElement | null;
    const opener = a && a !== document.body ? a : null;
    return () => {
      // Deferred past the current key event: an Enter keydown that closes the palette must not then "click" the button focus was just moved to.
      setTimeout(() => {
        const active = document.activeElement;
        if (active && active !== document.body && active.isConnected) return;
        const fallbacks = key.split("|").flatMap((sel) => [...document.querySelectorAll<HTMLElement>(sel)]);
        pickRestoreTarget<HTMLElement>([opener, ...fallbacks])?.focus();
      }, 0);
    };
  }, [open, key]);
}

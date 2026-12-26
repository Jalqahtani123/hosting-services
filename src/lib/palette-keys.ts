/** Keyboard model shared by both Ctrl+K palettes (combobox input, listbox results). Pure. */

export type PaletteKeyAction = "next" | "prev" | "first" | "last" | "select";

/**
 * Maps a key press in the search input to a list action, or null to leave the key alone.
 * Plain Home / End keep moving the text caret while there is a query; with an empty query (or with Ctrl / Cmd) they jump to the first / last result.
 */
export function paletteKeyAction(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; isComposing?: boolean; repeat?: boolean; keyCode?: number }, hasQuery: boolean): PaletteKeyAction | null {
  // Safari reports the Enter that commits an IME composition with isComposing=false and keyCode 229.
  if (e.isComposing || e.keyCode === 229) return null;
  const mod = Boolean(e.ctrlKey || e.metaKey);
  if (e.key === "ArrowDown") return "next";
  if (e.key === "ArrowUp") return "prev";
  if (e.key === "Home" && (mod || !hasQuery)) return "first";
  if (e.key === "End" && (mod || !hasQuery)) return "last";
  // A held Enter must never activate (or confirm) anything: only a fresh keydown selects.
  if (e.key === "Enter") return e.repeat ? null : "select";
  return null;
}

/** New active index after a navigation action (wraps around). `count` 0 gives -1. */
export function stepIndex(action: Exclude<PaletteKeyAction, "select">, current: number, count: number): number {
  if (count <= 0) return -1;
  if (action === "first") return 0;
  if (action === "last") return count - 1;
  const at = Math.min(Math.max(current, 0), count - 1);
  return action === "next" ? (at + 1) % count : (at - 1 + count) % count;
}

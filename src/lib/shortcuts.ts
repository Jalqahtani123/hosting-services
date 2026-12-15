/** Keyboard shortcut helpers: `g x` navigation sequences and the "typing in a field" guard (pure, unit-tested). */

export const SEQUENCE_TIMEOUT_MS = 1200;

export type SequenceTarget = { key: string; href: string; label: string; adminOnly?: boolean };
export const GO_SEQUENCES: SequenceTarget[] = [
  { key: "d", href: "/dashboard", label: "Dashboard" },
  { key: "w", href: "/dashboard/wallet", label: "Wallet" },
  { key: "s", href: "/dashboard/support", label: "Support" },
  { key: "a", href: "/admin", label: "Admin panel", adminOnly: true },
];

export type SequenceState = { pending: boolean; at: number };
export type SequenceResult = { state: SequenceState; href: string | null };

/** Feed key presses (lowercase `key`); returns the target href once `g` + a mapped key is typed within the timeout. */
export function stepSequence(state: SequenceState, key: string, now: number, allowAdmin: boolean): SequenceResult {
  const k = key.toLowerCase();
  const live = state.pending && now - state.at <= SEQUENCE_TIMEOUT_MS;
  if (live) {
    const target = GO_SEQUENCES.find((t) => t.key === k && (!t.adminOnly || allowAdmin));
    return { state: { pending: false, at: 0 }, href: target ? target.href : null };
  }
  if (k === "g") return { state: { pending: true, at: now }, href: null };
  return { state: { pending: false, at: 0 }, href: null };
}

/** True while focus is in something the user types into (so single-key shortcuts must be ignored). */
export function isTypingTarget(el: { tagName?: string; isContentEditable?: boolean; getAttribute?: (n: string) => string | null } | null | undefined): boolean {
  if (!el) return false;
  const tag = (el.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  const ce = el.getAttribute?.("contenteditable");
  return ce === "" || ce === "true";
}

export const SHORTCUT_ROWS: { keys: string[]; label: string; adminOnly?: boolean; group: "Global" | "Console" }[] = [
  { keys: ["Ctrl/⌘", "K"], label: "Open the command palette", group: "Global" },
  { keys: ["?"], label: "Show this cheat-sheet", group: "Global" },
  { keys: ["g", "d"], label: "Go to Dashboard", group: "Global" },
  { keys: ["g", "w"], label: "Go to Wallet", group: "Global" },
  { keys: ["g", "s"], label: "Go to Support", group: "Global" },
  { keys: ["g", "a"], label: "Go to Admin panel", group: "Global", adminOnly: true },
  { keys: ["Esc"], label: "Close dialogs and menus", group: "Global" },
  { keys: ["↑", "↓"], label: "Console: previous / next command", group: "Console" },
  { keys: ["Tab"], label: "Console: autocomplete player names", group: "Console" },
  { keys: ["Enter"], label: "Console: send the command", group: "Console" },
];

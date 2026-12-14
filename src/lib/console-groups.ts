import type { LogLine } from "./provisioner/types";

/** Pure helpers for the live console (shared by the browser view and unit tests). */

const CONTINUATION = /^(\s+at |\s*\.\.\. \d+ more|\s*Caused by:|\t)/;
export const LINE_PREFIX = /^\[\d{2}:\d{2}:\d{2}(?: [A-Z]+)?\]:?\s?/;

export type Group = { key: string; head: LogLine; rest: LogLine[]; level: LogLine["level"] };

/** Stack-trace lines are attached to the line above, so Lite mode can fold them and filters keep them together. */
export function groupLines(lines: LogLine[]): Group[] {
  const out: Group[] = [];
  const seen = new Map<number, number>();
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (prev && CONTINUATION.test(l.text)) {
      prev.rest.push(l);
      if (l.level === "error" && prev.level !== "error") prev.level = prev.level === "warn" ? "warn" : "error";
    } else {
      // several lines can share a millisecond timestamp — keep keys unique and stable
      const n = seen.get(l.ts) ?? 0;
      seen.set(l.ts, n + 1);
      out.push({ key: n ? `${l.ts}.${n}` : `${l.ts}`, head: l, rest: [], level: l.level });
    }
  }
  return out;
}


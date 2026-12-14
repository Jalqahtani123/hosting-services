import type { LogLine } from "./provisioner/types";

/** Pure helpers for the live console (shared by the browser view and unit tests). */

const CONTINUATION = /^(\s+at |\s*\.\.\. \d+ more|\s*Caused by:|\t)/;
export const LINE_PREFIX = /^\[\d{2}:\d{2}:\d{2}(?: [A-Z]+)?\]:?\s?/;

export type Group = { key: string; head: LogLine; rest: LogLine[]; level: LogLine["level"] };

/** Stack-trace lines are attached to the line above, so Lite mode can fold them and filters keep them together. */
export function groupLines(lines: LogLine[]): Group[] {
  const out: Group[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (prev && CONTINUATION.test(l.text)) {
      prev.rest.push(l);
      if (l.level === "error" && prev.level !== "error") prev.level = prev.level === "warn" ? "warn" : "error";
    } else out.push({ key: `${l.ts}`, head: l, rest: [], level: l.level });
  }
  return out;
}


/**
 * Minimal 5-field cron implementation (minute hour day-of-month month day-of-week).
 * Expressions are evaluated in a fixed UTC offset — Qatar time (UTC+3, no DST) by default.
 */

export const QATAR_OFFSET_MINUTES = 180;

function shift(date: Date, offsetMinutes: number): Date {
  return new Date(date.getTime() + offsetMinutes * 60_000);
}

const RANGES: [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function parseField(field: string, [min, max]: [number, number]): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) return null;
    let lo = min;
    let hi = max;
    if (m[1] !== "*") {
      const [a, b] = m[1].split("-").map(Number);
      lo = a;
      hi = b ?? (m[2] ? max : a);
    }
    if (lo < min || hi > max || lo > hi) return null;
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out;
}

export type ParsedCron = { minutes: Set<number>; hours: Set<number>; dom: Set<number>; months: Set<number>; dow: Set<number>; domStar: boolean; dowStar: boolean };

export function parseCron(expr: string): ParsedCron | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const sets = parts.map((p, i) => parseField(p, RANGES[i]));
  if (sets.some((s) => s === null)) return null;
  const dow = sets[4]!;
  if (dow.has(7)) dow.add(0);
  return {
    minutes: sets[0]!,
    hours: sets[1]!,
    dom: sets[2]!,
    months: sets[3]!,
    dow,
    domStar: parts[2] === "*",
    dowStar: parts[4] === "*",
  };
}

export function isValidCron(expr: string): boolean {
  return parseCron(expr) !== null;
}

export function cronMatches(expr: string | ParsedCron, at: Date, offsetMinutes = 0): boolean {
  const c = typeof expr === "string" ? parseCron(expr) : expr;
  if (!c) return false;
  const date = shift(at, offsetMinutes);
  if (!c.minutes.has(date.getUTCMinutes())) return false;
  if (!c.hours.has(date.getUTCHours())) return false;
  if (!c.months.has(date.getUTCMonth() + 1)) return false;
  const domOk = c.dom.has(date.getUTCDate());
  const dowOk = c.dow.has(date.getUTCDay());
  // Standard cron semantics: if both fields are restricted, either may match.
  if (!c.domStar && !c.dowStar) return domOk || dowOk;
  return domOk && dowOk;
}

/** True when the task should fire in the current minute and hasn't already. */
export function isDue(expr: string, lastRunAt: Date | null, now: Date = new Date(), offsetMinutes = 0): boolean {
  if (!cronMatches(expr, now, offsetMinutes)) return false;
  const minuteStart = new Date(now);
  minuteStart.setUTCSeconds(0, 0);
  return !lastRunAt || lastRunAt < minuteStart;
}

export function nextRun(expr: string, from: Date = new Date(), offsetMinutes = 0, limitMinutes = 60 * 24 * 366): Date | null {
  const c = parseCron(expr);
  if (!c) return null;
  const d = new Date(from);
  d.setUTCSeconds(0, 0);
  for (let i = 0; i < limitMinutes; i++) {
    d.setUTCMinutes(d.getUTCMinutes() + 1);
    if (cronMatches(c, d, offsetMinutes)) return new Date(d);
  }
  return null;
}

export const CRON_PRESETS = [
  { label: "Every day at 05:00 (Qatar)", cron: "0 5 * * *" },
  { label: "Every 6 hours", cron: "0 */6 * * *" },
  { label: "Every hour", cron: "0 * * * *" },
  { label: "Every 30 minutes", cron: "*/30 * * * *" },
  { label: "Every Friday 06:00 (Qatar)", cron: "0 6 * * 5" },
];

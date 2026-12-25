import { translate, type Lang } from "./i18n-dict";
import { pluralKey } from "./plural";

/** No-code schedule builder → cron (evaluated in Asia/Qatar by the scheduler). Pure & unit-tested. */

export type ScheduleSpec =
  | { kind: "daily"; time: string }
  | { kind: "weekly"; time: string; days: number[] }
  | { kind: "every"; hours: number };

function hm(time: string): [number, number] {
  const m = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) throw new Error("Time must look like 05:00");
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error("Time must be between 00:00 and 23:59");
  return [h, min];
}

export function buildCron(spec: ScheduleSpec): string {
  if (spec.kind === "every") {
    if (![1, 2, 3, 4, 6, 8, 12].includes(spec.hours)) throw new Error("Choose 1, 2, 3, 4, 6, 8 or 12 hours");
    return spec.hours === 1 ? "0 * * * *" : `0 */${spec.hours} * * *`;
  }
  const [h, m] = hm(spec.time);
  if (spec.kind === "daily") return `${m} ${h} * * *`;
  const days = [...new Set(spec.days)].filter((d) => d >= 0 && d <= 6).sort();
  if (!days.length) throw new Error("Pick at least one day");
  return `${m} ${h} * * ${days.join(",")}`;
}

/** Cron for an event N minutes earlier (countdown warnings) — rolls back across midnight and weekdays. */
export function shiftCronEarlier(spec: ScheduleSpec, minutes: number): string {
  if (spec.kind === "every") {
    const total = (60 - (minutes % 60)) % 60;
    const hourShift = minutes % 60 === 0 ? minutes / 60 : Math.floor(minutes / 60) + 1;
    if (spec.hours === 1) return `${total} * * * *`;
    const hours = Array.from({ length: 24 / spec.hours }, (_, i) => (((i * spec.hours - hourShift) % 24) + 24) % 24).sort((a, b) => a - b);
    return `${total} ${hours.join(",")} * * *`;
  }
  const [h, m] = hm(spec.time);
  let t = h * 60 + m - minutes;
  let dayShift = 0;
  while (t < 0) {
    t += 1440;
    dayShift++;
  }
  const nh = Math.floor(t / 60);
  const nm = t % 60;
  if (spec.kind === "daily") return `${nm} ${nh} * * *`;
  const days = [...new Set(spec.days.map((d) => (((d - dayShift) % 7) + 7) % 7))].sort();
  return `${nm} ${nh} * * ${days.join(",")}`;
}


/** Plain description of the crons this builder makes, in English or Arabic (falls back to the raw cron). */
export function describeCron(cron: string, lang: Lang = "en"): string {
  const p = cron.trim().split(/\s+/);
  if (p.length !== 5) return cron;
  const [m, h, dom, mon, dow] = p;
  if (dom !== "*" || mon !== "*") return cron;
  const time = /^\d+$/.test(m) && /^\d+$/.test(h) ? `${h.padStart(2, "0")}:${m.padStart(2, "0")}` : null;
  if (h === "*" && /^\d+$/.test(m) && dow === "*") return m === "0" ? translate(lang, "panel.tools.cron.hourly") : translate(lang, "panel.tools.cron.hourlyAt", { m: m.padStart(2, "0") });
  const every = h.match(/^\*\/(\d+)$/);
  if (every && /^\d+$/.test(m) && dow === "*") return translate(lang, pluralKey(lang, "panel.tools.cron.everyN", Number(every[1])), { n: every[1] });
  if (time && dow === "*") return translate(lang, "panel.tools.cron.daily", { time });
  if (time && /^[\d,]+$/.test(dow)) return translate(lang, "panel.tools.cron.weekly", { days: dow.split(",").map((d) => translate(lang, `panel.tools.day.${Number(d) % 7}`)).join(lang === "ar" ? "، " : ", "), time });
  return cron;
}

/** Reverse of buildCron for editing — null when the cron was written by hand. */
export function specFromCron(cron: string): ScheduleSpec | null {
  const p = cron.trim().split(/\s+/);
  if (p.length !== 5 || p[2] !== "*" || p[3] !== "*") return null;
  const [m, h, , , dow] = p;
  if (m === "0" && h === "*" && dow === "*") return { kind: "every", hours: 1 };
  const every = h.match(/^\*\/(\d+)$/);
  if (m === "0" && every && dow === "*" && [2, 3, 4, 6, 8, 12].includes(Number(every[1]))) return { kind: "every", hours: Number(every[1]) };
  if (!/^\d+$/.test(m) || !/^\d+$/.test(h) || Number(m) > 59 || Number(h) > 23) return null;
  const time = `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
  if (dow === "*") return { kind: "daily", time };
  if (/^[0-6](,[0-6])*$/.test(dow)) return { kind: "weekly", time, days: dow.split(",").map(Number) };
  return null;
}

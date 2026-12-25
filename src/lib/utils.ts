import clsx, { type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export function timeAgo(date: Date | string, lang: "en" | "ar" = "en"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (lang === "ar") {
    if (s < 60) return `منذ ${s} ث`;
    if (s < 3600) return `منذ ${Math.floor(s / 60)} د`;
    if (s < 86400) return `منذ ${Math.floor(s / 3600)} س`;
    return `منذ ${Math.floor(s / 86400)} ي`;
  }
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
/** Qatar is UTC+3 all year (no DST), so dates can be formatted deterministically on server and client. */
const APP_OFFSET_MS = 3 * 60 * 60 * 1000;

function toAppTime(date: Date | string): Date {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Date(d.getTime() + APP_OFFSET_MS);
}
const pad = (n: number) => String(n).padStart(2, "0");

export function shortDate(date: Date | string | null | undefined, lang: "en" | "ar" = "en"): string {
  if (!date) return "-";
  const d = toAppTime(date);
  return `${pad(d.getUTCDate())} ${(lang === "ar" ? MONTHS_AR : MONTHS)[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function dateTime(date: Date | string | null | undefined, lang: "en" | "ar" = "en"): string {
  if (!date) return "-";
  const d = toAppTime(date);
  return `${pad(d.getUTCDate())} ${(lang === "ar" ? MONTHS_AR : MONTHS)[d.getUTCMonth()]}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "4d 18h", "3h 12m", "45m 10s" — used for grace-period deletion countdowns. */
export function formatCountdown(ms: number): string {
  if (ms <= 0) return "0m";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

/** Reorder helper used by every dnd-kit sortable list. */
export function arrayMove<T>(arr: T[], from: number, to: number): T[] {
  const copy = arr.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/** "15 Dec 2026, 14:05" in Qatar time (UTC+3, deterministic on server and client). */
export function fullDateTime(date: Date | string | null | undefined, lang: "en" | "ar" = "en"): string {
  if (!date) return "-";
  const d = toAppTime(date);
  return `${pad(d.getUTCDate())} ${(lang === "ar" ? MONTHS_AR : MONTHS)[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

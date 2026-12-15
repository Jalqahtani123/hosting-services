/** Pure formatting for the /status 30-day uptime bar tooltips (dates are Doha calendar days, stored as UTC-midnight). */

export const INCIDENT_THRESHOLD = 99.5;

const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
};
const WEEKDAYS = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  ar: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
};

export type UptimeTip = { date: string; pct: string; incident: boolean; note: string | null };

/** "Mon 14 Dec 2026" for the Doha day whose UTC-midnight instant is `day`. */
export function formatDohaDay(day: Date | string, lang: "en" | "ar" = "en"): string {
  const d = new Date(day);
  return `${WEEKDAYS[lang][d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function uptimeTip(day: Date | string, pct: number | null, lang: "en" | "ar" = "en"): UptimeTip {
  const date = formatDohaDay(day, lang);
  if (pct === null || !Number.isFinite(pct)) return { date, pct: lang === "ar" ? "لا توجد بيانات" : "No data", incident: false, note: null };
  const clamped = Math.min(100, Math.max(0, pct));
  const incident = clamped < INCIDENT_THRESHOLD;
  return {
    date,
    pct: `${clamped.toFixed(2)}%`,
    incident,
    note: incident ? (lang === "ar" ? "حادثة: انخفاض في التشغيل هذا اليوم" : "Incident: reduced availability this day") : null,
  };
}

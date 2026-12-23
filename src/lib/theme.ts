/** Theme colours (pure). The database defaults predate the obsidian design system (green #22c55e, indigo #6366f1). */
export const LEGACY_BRAND = "#22c55e";
/** Deprecated fallback: only used to detect the old database default so it is ignored. It is never rendered. */
export const LEGACY_ACCENT = "#6366f1";
export const DEFAULT_BRAND = "#10b981";
export const DEFAULT_ACCENT = "#38bdf8";

const isLegacy = (value: string | null | undefined, legacy: string) => !value || value.trim().toLowerCase() === legacy;

/**
 * CSS variables for the <body>: only colours the admin really customised are injected. An untouched legacy default is left out
 * so the design system's emerald (calls to action, live status) and ice-cyan (telemetry) tokens apply instead of the old green and indigo.
 */
export function themeVars(primary: string | null | undefined, accent: string | null | undefined): Record<string, string> {
  const vars: Record<string, string> = {};
  if (!isLegacy(primary, LEGACY_BRAND)) vars["--brand"] = primary!.trim();
  if (!isLegacy(accent, LEGACY_ACCENT)) vars["--accent"] = accent!.trim();
  return vars;
}

/** Browser theme colour (the address bar on phones). */
export function themeColor(primary: string | null | undefined): string {
  return isLegacy(primary, LEGACY_BRAND) ? DEFAULT_BRAND : primary!.trim();
}

export const DASHBOARD_WIDGETS = ["wallet", "resources", "console", "tickets"] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

export const ADMIN_KPIS = ["mrr", "revenue", "servers", "spots", "topups", "credits", "ram", "tickets", "signups"] as const;
export type AdminKpi = (typeof ADMIN_KPIS)[number];

export function orderedIds<T extends string>(saved: unknown, all: readonly T[]): T[] {
  const list = Array.isArray(saved) ? saved.filter((x): x is T => all.includes(x as T)) : [];
  return [...new Set([...list, ...all])];
}

import { normalizeSearch } from "./search-normalize";
import type { PermissionKey, StaffPermissionSet } from "./rbac-types";

/** Pure helpers behind the global Ctrl+K palette (ranking, grouping, role-filtered navigation, recents). */

export type PaletteKind = "page" | "server" | "ticket" | "mode" | "user";
export type PaletteItem = { id: string; kind: PaletteKind; label: string; sub?: string; href: string; keywords?: string };

export const KIND_LABEL: Record<PaletteKind, string> = { page: "Pages", server: "Servers", ticket: "Tickets", mode: "Network modes", user: "Users" };
export const KIND_ORDER: PaletteKind[] = ["page", "server", "ticket", "mode", "user"];

/** 0 = no match. Higher is better: exact > prefix > word-prefix > substring > in-order subsequence. Both sides are folded first (case, diacritics, alef/hamza, teh marbuta, Arabic-Indic digits). */
export function fuzzyScore(query: string, text: string): number {
  const q = normalizeSearch(query);
  const t = normalizeSearch(text);
  if (!q) return 1;
  if (!t) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80 - Math.min(20, t.length - q.length);
  const wordAt = t.split(/[\s\-_/@.]+/).findIndex((w) => w.startsWith(q));
  if (wordAt >= 0) return 60 - Math.min(10, wordAt);
  const idx = t.indexOf(q);
  if (idx >= 0) return 45 - Math.min(15, idx);
  // multi-token: every token must match somewhere
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tok) => t.includes(tok))) return 30;
  // subsequence
  let ti = 0;
  let gaps = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    gaps += found - ti;
    ti = found + 1;
  }
  return Math.max(1, 20 - Math.min(18, gaps));
}

export function scoreItem(query: string, item: PaletteItem): number {
  const a = fuzzyScore(query, item.label) * 2;
  const b = item.sub ? fuzzyScore(query, item.sub) : 0;
  const c = item.keywords ? fuzzyScore(query, item.keywords) : 0;
  return Math.max(a, b, c);
}

/** Filter + rank (stable for ties). Empty query keeps the original order. */
export function rankItems(items: PaletteItem[], query: string, limit = 40): PaletteItem[] {
  if (!query.trim()) return items.slice(0, limit);
  return items
    .map((item, i) => ({ item, i, s: scoreItem(query, item) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}

export type PaletteGroup = { kind: PaletteKind | "recent"; label: string; items: PaletteItem[] };

/** Group in KIND_ORDER, keeping rank order inside each group. */
export function groupItems(items: PaletteItem[]): PaletteGroup[] {
  return KIND_ORDER.map((kind) => ({ kind, label: KIND_LABEL[kind], items: items.filter((i) => i.kind === kind) })).filter((g) => g.items.length);
}

/** Flat order the keyboard walks through (matches the visual order of groups). */
export const flattenGroups = (groups: PaletteGroup[]): PaletteItem[] => groups.flatMap((g) => g.items);

export function pushRecent(list: PaletteItem[], item: PaletteItem, max = 6): PaletteItem[] {
  return [item, ...list.filter((x) => x.id !== item.id)].slice(0, max);
}

/* ───────────── Navigation entries ───────────── */

export type NavEntry = { href: string; label: string; keywords: string; anyOf?: PermissionKey[]; adminOnly?: boolean };

export const DASHBOARD_PAGES: NavEntry[] = [
  { href: "/dashboard", label: "Overview", keywords: "dashboard home my servers الرئيسية لوحة التحكم سيرفراتي" },
  { href: "/configure", label: "Deploy server", keywords: "new order buy create شراء طلب جديد انشاء سيرفر" },
  { href: "/dashboard/wallet", label: "Wallet", keywords: "balance top up credit referral transactions المحفظة رصيد شحن معاملات" },
  { href: "/dashboard/support", label: "Support", keywords: "tickets help contact الدعم تذاكر مساعدة تواصل" },
  { href: "/dashboard/account", label: "Account", keywords: "profile password security 2fa settings الحساب الملف الشخصي كلمة المرور الامان الاعدادات" },
];

/** Mirrors the admin sidebar rules in src/app/admin/layout.tsx: ADMIN sees all, STAFF sees entries whose `anyOf` permission is granted (no `anyOf` = every staff member), adminOnly entries are ADMIN only. */
export const ADMIN_PAGES: NavEntry[] = [
  { href: "/admin", label: "Command center", keywords: "admin overview stats" },
  { href: "/admin/servers", label: "Servers & nodes", keywords: "all servers nodes", anyOf: ["canViewAllServers"] },
  { href: "/admin/users", label: "Users & wallets", keywords: "customers accounts", anyOf: ["canViewCustomerEmail", "canViewWalletBalances"] },
  { href: "/admin/tickets", label: "Support desk", keywords: "tickets support receipts", anyOf: ["canViewTickets", "canViewTopUpReceipts", "canManageGraceHolds"] },
  { href: "/admin/crafty", label: "Crafty monitor", keywords: "crafty fleet", anyOf: ["canViewCraftyMonitor"] },
  { href: "/admin/network", label: "Network showcase", keywords: "modes network homepage", anyOf: ["canManageNetworkShowcase"] },
  { href: "/admin/ports", label: "Port & server map", keywords: "ports scanner", anyOf: ["canViewPortScanner"] },
  { href: "/admin/plans", label: "Plans & pricing", keywords: "plan formula price", adminOnly: true },
  { href: "/admin/presets", label: "Preset builder", keywords: "presets modpacks", adminOnly: true },
  { href: "/admin/appearance", label: "Appearance", keywords: "brand logo theme", adminOnly: true },
  { href: "/admin/settings", label: "Promos & growth", keywords: "promo codes referral settings", adminOnly: true },
  { href: "/admin/operations", label: "Operations", keywords: "billing rules maintenance", adminOnly: true },
  { href: "/admin/audit", label: "Audit log", keywords: "log history", adminOnly: true },
];

export type NavViewer = { role: string; perms: StaffPermissionSet };

export function adminPagesFor(viewer: NavViewer): NavEntry[] {
  if (viewer.role !== "ADMIN" && viewer.role !== "STAFF") return [];
  const admin = viewer.role === "ADMIN";
  return ADMIN_PAGES.filter((e) => admin || (!e.adminOnly && (!e.anyOf || e.anyOf.some((k) => viewer.perms[k]))));
}

export function pageItemsFor(viewer: NavViewer): PaletteItem[] {
  const toItem = (e: NavEntry, sub: string): PaletteItem => ({ id: `page:${e.href}`, kind: "page", label: e.label, sub, href: e.href, keywords: e.keywords });
  return [...DASHBOARD_PAGES.map((e) => toItem(e, "Dashboard")), ...adminPagesFor(viewer).map((e) => toItem(e, "Admin"))];
}

/** Role gates for the data sections of `commandSearch`. */
export function searchScopes(viewer: NavViewer) {
  const admin = viewer.role === "ADMIN";
  const staff = admin || viewer.role === "STAFF";
  const p = viewer.perms;
  return {
    allServers: admin || (staff && p.canViewAllServers),
    allTickets: admin || (staff && p.canViewTickets),
    modes: admin || (staff && p.canManageNetworkShowcase),
    users: admin || (staff && p.canViewCustomerEmail),
  };
}

/* ───────────── Breadcrumbs ───────────── */

const SEGMENT_LABEL: Record<string, string> = {
  dashboard: "Dashboard", admin: "Admin", servers: "Servers", deploy: "Deploy", wallet: "Wallet", support: "Support", account: "Account",
  users: "Users", tickets: "Tickets", network: "Network", ports: "Ports", plans: "Plans", presets: "Presets", appearance: "Appearance",
  settings: "Promos & growth", operations: "Operations", audit: "Audit log", crafty: "Crafty", receipts: "Receipts", topups: "Top-ups",
  reports: "Reports", monthly: "Monthly report", view: "Inspect",
};
export const TOOL_CRUMB: Record<string, string> = {
  console: "Console", files: "Files", versions: "Versions", world: "World", properties: "Properties", motd: "MOTD", players: "Players",
  icon: "Icon", plugins: "Plugins", bedrock: "Bedrock", backups: "Backups", java: "Java", schedules: "Schedules", resources: "Resources", profiler: "Profiler", activity: "Activity", users: "Sub-users", billing: "Billing",
};
/** Keys of the built-in crumb labels (each has a `crumb.*` dictionary entry). */
export const SEGMENT_LABEL_KEYS = Object.keys(SEGMENT_LABEL);
export const TOOL_CRUMB_KEYS = Object.keys(TOOL_CRUMB);
/** `labelKey` is set only for built-in labels (path segments and tool names), never for names a customer chose. */
export type Crumb = { label: string; href?: string; labelKey?: string };

/** Translates a built-in crumb label (path segment or tool name); names of servers, tickets and other ids pass through untouched. */
export function localizeCrumbLabel(crumb: Crumb, t: (key: string) => string): string {
  return crumb.labelKey ? t(crumb.labelKey) : crumb.label;
}

/** Breadcrumbs from the path; an opaque id segment is replaced by `names[id]` (or truncated) when known. */
export function buildCrumbs(pathname: string, names: Record<string, string> = {}, tool?: string | null): Crumb[] {
  const segs = pathname.split("?")[0].split("/").filter(Boolean);
  const crumbs: Crumb[] = [];
  let acc = "";
  segs.forEach((seg, i) => {
    acc += `/${seg}`;
    const last = i === segs.length - 1;
    const known = SEGMENT_LABEL[seg];
    const label = known ?? names[seg] ?? (seg.length > 14 ? `${seg.slice(0, 8)}…` : seg);
    // "/dashboard/servers" has no index page of its own: link it to the dashboard.
    const href = seg === "servers" && segs[0] === "dashboard" ? "/dashboard" : acc;
    // Segments without a page of their own (/admin/users/<id>, /admin/reports) are plain text: linking them 404s on prefetch.
    const noIndex = segs[0] === "admin" && ((segs[1] === "users" && i === 2) || (segs[1] === "reports" && i === 1));
    crumbs.push({ label, href: (last && !tool) || noIndex ? undefined : href, ...(known ? { labelKey: `crumb.${seg}` } : {}) });
  });
  if (tool && TOOL_CRUMB[tool]) crumbs.push({ label: TOOL_CRUMB[tool], labelKey: `crumb.tool.${tool}` });
  return crumbs;
}

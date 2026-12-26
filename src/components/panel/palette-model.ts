import { fuzzyScore } from "@/lib/command-search";
import type { PowerAction } from "@/lib/provisioner/types";
import type { ToolDef, ToolId } from "./tools";

/** Pure model behind the server panel's Ctrl+K palette: entries, ranking, power-action visibility, confirm step and recents. */

export type PaletteGroupId = "recent" | "tools" | "actions" | "servers";
export const PALETTE_GROUP_ORDER: PaletteGroupId[] = ["recent", "tools", "actions", "servers"];

export type PaletteAction = Extract<PowerAction, "start" | "stop" | "restart">;

export type PaletteEntry =
  | { key: string; group: "recent" | "tools"; type: "tool"; id: ToolId; label: string; keywords: string; sub?: string }
  | { key: string; group: "actions"; type: "power"; id: PaletteAction; label: string; keywords: string; sub?: string }
  | { key: string; group: "servers"; type: "server"; id: string; label: string; keywords: string; sub?: string };

/** Arabic aliases per tool, searched next to the English keywords. */
export const TOOL_KEYWORDS_AR: Record<ToolId, string> = {
  console: "كونسول وحدة التحكم الاوامر سجل لوج",
  files: "ملفات الملفات مدير الملفات رفع تعديل",
  proxy: "بروكسي فيلوسيتي بنجي شبكة لوبي",
  versions: "اصدارات نسخة نسخ تحديث ترقية برنامج",
  world: "عالم العالم خريطة سييد",
  properties: "خصائص اعدادات السيرفر وضع اللعب صعوبة القائمة البيضاء",
  motd: "رسالة اليوم عنوان القائمة الوصف الوان",
  players: "لاعبين اللاعبين حظر طرد قائمة بيضاء اوب",
  icon: "ايقونة صورة شعار",
  resourcepack: "حزمة موارد تكستشر ريسورس باك",
  plugins: "اضافات بلجنز بلغن مودات تثبيت",
  bedrock: "بيدروك جوال موبايل اكسبوكس",
  backups: "نسخ احتياطي نسخة احتياطية باكب استرجاع استعادة",
  java: "جافا بيئة التشغيل ذاكرة",
  resources: "موارد الموارد رسوم بيانية رسم معالج ذاكرة تخزين استخدام مباشر سجل اداء",
  profiler: "تأخر لاق اداء بطء",
  mctools: "ادوات ماينكرافت حاسبة احداثيات نذر",
  schedules: "الجدولة جدولة جداول مهام مجدولة تلقائي اعادة تشغيل تلقائية",
  users: "مستخدمين فرعيين شريك دعوة صلاحيات",
  activity: "نشاط سجل النشاط تاريخ",
  billing: "فواتير الدفع تجديد محفظة نطاق دومين اشتراك",
};

export const POWER_KEYWORDS: Record<PaletteAction, string> = {
  start: "start run boot turn on power on play شغل تشغيل ابدأ بدء",
  stop: "stop shut down turn off power off halt ايقاف اطفاء اغلاق",
  restart: "restart reboot reload اعادة تشغيل ريستارت",
};

/** Statuses that have a `panel.status.*` label. */
export const PANEL_STATUSES: readonly string[] = ["RUNNING", "STARTING", "STOPPING", "STOPPED", "INSTALLING", "CRASHED", "SUSPENDED"];

/** Which power actions make sense: none without permission or while locked, start when offline, stop + restart when running. Kill is never offered here. */
export function powerActionsFor(status: string, canPower: boolean): PaletteAction[] {
  if (!canPower) return [];
  if (status === "RUNNING") return ["restart", "stop"];
  if (status === "STOPPED" || status === "CRASHED") return ["start"];
  return [];
}

/** Stop and restart interrupt players, so they need a second, explicit confirmation. */
export const needsConfirm = (action: PaletteAction): boolean => action !== "start";

/**
 * One activation (Enter or click) of an action entry. `pending` is the entry key already waiting for confirmation.
 * Returns whether to run the action now and the new pending key.
 */
export function stepConfirm(pending: string | null, entry: { key: string; id: PaletteAction }): { run: boolean; pending: string | null } {
  if (!needsConfirm(entry.id)) return { run: true, pending: null };
  if (pending === entry.key) return { run: true, pending: null };
  return { run: false, pending: entry.key };
}

/* ───────────── Ranking ───────────── */

/** Keywords match as whole-word / substring only (a fuzzy in-order subsequence across a long keyword list is noise); the label may also match as a subsequence. */
export function scoreEntry(query: string, entry: Pick<PaletteEntry, "label" | "keywords" | "sub">): number {
  const label = fuzzyScore(query, entry.label) * 2;
  const kw = fuzzyScore(query, entry.keywords);
  const sub = entry.sub ? fuzzyScore(query, entry.sub) : 0;
  return Math.max(label, kw > 20 ? kw : 0, sub > 20 ? sub : 0);
}

/** Filter and rank (stable on ties). An empty query keeps the original order. */
export function rankEntries<T extends Pick<PaletteEntry, "label" | "keywords" | "sub">>(entries: T[], query: string): T[] {
  if (!query.trim()) return entries;
  return entries
    .map((entry, i) => ({ entry, i, s: scoreEntry(query, entry) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.entry);
}

export type PaletteSection = { group: PaletteGroupId; entries: PaletteEntry[] };

/** Groups in fixed order, dropping empty ones. Recents show only for an empty query. */
export function buildSections(entries: PaletteEntry[], query: string, recents: PaletteEntry[]): PaletteSection[] {
  const searching = Boolean(query.trim());
  const by = (g: PaletteGroupId) => (g === "recent" ? (searching ? [] : recents) : rankEntries(entries.filter((e) => e.group === g), query));
  return PALETTE_GROUP_ORDER.map((group) => ({ group, entries: by(group) })).filter((s) => s.entries.length);
}

/* ───────────── Entries ───────────── */

export type EntryLabels = {
  tool: (def: ToolDef) => string;
  power: (action: PaletteAction) => string;
};

export const MAX_SERVER_ENTRIES = 6;

export function toolEntries(tools: ToolDef[], labels: EntryLabels): PaletteEntry[] {
  return tools.map((d) => ({ key: `tool:${d.id}`, group: "tools" as const, type: "tool" as const, id: d.id, label: labels.tool(d), keywords: `${d.label} ${d.keywords} ${TOOL_KEYWORDS_AR[d.id]}` }));
}

export function powerEntries(status: string, canPower: boolean, labels: EntryLabels): PaletteEntry[] {
  return powerActionsFor(status, canPower).map((a) => ({ key: `power:${a}`, group: "actions" as const, type: "power" as const, id: a, label: labels.power(a), keywords: POWER_KEYWORDS[a] }));
}

export function serverEntries(servers: { id: string; name: string; status: string }[], currentId: string, statusLabel: (status: string) => string): PaletteEntry[] {
  return servers.filter((s) => s.id !== currentId).map((s) => ({ key: `server:${s.id}`, group: "servers" as const, type: "server" as const, id: s.id, label: s.name, keywords: "", sub: statusLabel(s.status) }));
}

/** Without a query the switcher shows only the first few servers; a query searches all of them. */
export const limitServers = (entries: PaletteEntry[], query: string): PaletteEntry[] => (query.trim() ? entries : entries.slice(0, MAX_SERVER_ENTRIES));

/* ───────────── Recents (tool ids only) ───────────── */

export const PANEL_RECENT_KEY = "panel-palette:recent:v1";
export const MAX_PANEL_RECENTS = 5;

export function pushToolRecent(list: ToolId[], id: ToolId, max = MAX_PANEL_RECENTS): ToolId[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}

const MAX_RECENTS_RAW = 2000;
const MAX_RECENTS_SCAN = 50;

/** Parses stored recents, keeping only known tool ids (anything else in storage is ignored). */
export function parseToolRecents(raw: string | null, valid: readonly string[]): ToolId[] {
  if (raw && raw.length > MAX_RECENTS_RAW) return [];
  try {
    const data: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: ToolId[] = [];
    for (const x of data.slice(0, MAX_RECENTS_SCAN)) if (typeof x === "string" && valid.includes(x) && !seen.has(x)) (seen.add(x), out.push(x as ToolId));
    return out.slice(0, MAX_PANEL_RECENTS);
  } catch {
    return [];
  }
}

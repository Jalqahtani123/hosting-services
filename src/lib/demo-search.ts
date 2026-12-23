/**
 * Pure search model for the /demo command palette and the file-manager filter. No clock, no random source, no storage:
 * the same inputs always give the same ordered result. Matching ignores case and diacritics (Arabic marks included).
 */
import { ROOT, baseName, parentOf, type DemoFs } from "./demo-fs";

export type SearchKind = "tab" | "action" | "folder" | "file";
export type SearchTarget =
  | { type: "tab"; tab: string }
  | { type: "path"; path: string; dir: boolean }
  | { type: "action"; action: "reset" | "doctor" };
export type SearchItem = {
  /** Unique and stable, usable in a test id. */
  id: string;
  kind: SearchKind;
  label: string;
  /** Extra search words that are not shown (the tool keywords). */
  keywords: string;
  /** Secondary text shown under the label (the folder of a file). */
  hint: string;
  target: SearchTarget;
};

export const MAX_SEARCH_RESULTS = 8;

/** Lower case, no combining marks, no Arabic tatweel, one alef form and one yeh form (heh / teh marbuta are left as typed), single spaces. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/\u0649/g, "\u064a")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** 4 exact, 3 prefix, 2 word prefix, 1 substring, 0 no match. Both sides must already be normalized. */
export function matchScore(query: string, text: string): number {
  if (!query || !text) return 0;
  if (text === query) return 4;
  if (text.startsWith(query)) return 3;
  if (words(text).some((w) => w.startsWith(query))) return 2;
  return text.includes(query) ? 1 : 0;
}

/** Filter used by the file manager: does this name contain the (normalized) query anywhere? An empty query matches everything. */
export const matchesFilter = (name: string, rawQuery: string): boolean => {
  const q = normalizeText(rawQuery);
  return !q || normalizeText(name).includes(q);
};

const KIND_ORDER: Record<SearchKind, number> = { tab: 0, action: 1, folder: 2, file: 3 };

/** The label counts fully; keywords only count as a word prefix (1.5) or a substring (0.5); a folder path matches as a substring (0.75). */
function scoreItem(q: string, item: SearchItem, path: string): number {
  const label = matchScore(q, normalizeText(item.label));
  if (label) return label;
  if (path && normalizeText(path).includes(q)) return 0.75;
  const kw = normalizeText(item.keywords);
  if (!kw) return 0;
  if (words(kw).some((w) => w.startsWith(q))) return 1.5;
  return kw.includes(q) ? 0.5 : 0;
}

/** Best matches first (score, then tab < action < folder < file, then the order of `items`), at most `max`. An empty query lists the tabs in rail order. */
export function searchItems(items: readonly SearchItem[], rawQuery: string, max = MAX_SEARCH_RESULTS): SearchItem[] {
  const q = normalizeText(rawQuery);
  if (!q) return items.filter((i) => i.kind === "tab");
  return items
    .map((item, index) => ({ item, index, score: scoreItem(q, item, item.target.type === "path" ? item.target.path : "") }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] || a.index - b.index)
    .slice(0, max)
    .map((r) => r.item);
}

export type SearchTab = { id: string; label: string; keywords: string };
export type SearchAction = { action: "reset" | "doctor"; label: string; keywords: string };

/** Tabs (rail order), actions, then every folder and file of the tree (sorted by path so the order never depends on insertion). */
export function buildSearchItems(tabs: readonly SearchTab[], actions: readonly SearchAction[], fs: DemoFs): SearchItem[] {
  const nodes = [...fs].filter((n) => n.path !== ROOT).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return [
    ...tabs.map<SearchItem>((t) => ({ id: `tab-${t.id}`, kind: "tab", label: t.label, keywords: t.keywords, hint: "", target: { type: "tab", tab: t.id } })),
    ...actions.map<SearchItem>((a) => ({ id: `action-${a.action}`, kind: "action", label: a.label, keywords: a.keywords, hint: "", target: { type: "action", action: a.action } })),
    ...nodes.map<SearchItem>((n) => ({
      id: `${n.kind === "dir" ? "folder" : "file"}-${n.path}`,
      kind: n.kind === "dir" ? "folder" : "file",
      label: baseName(n.path),
      keywords: "",
      hint: parentOf(n.path),
      target: { type: "path", path: n.path, dir: n.kind === "dir" },
    })),
  ];
}

/** Pure helpers for the notification bell (new-item detection + preferences). */

export type FeedItem = { id: string; title: string; body: string; level: string; link: string | null; createdAt: string };
export type NotifPrefs = { sound: boolean; browser: boolean };
export const DEFAULT_NOTIF_PREFS: NotifPrefs = { sound: false, browser: false };
export const NOTIF_PREFS_KEY = "notif:prefs:v1";

/** Items that were not in `seen`. `seen === null` means "first poll": nothing is new (avoids a chime on page load). */
export function newNotifications(seen: ReadonlySet<string> | null, items: FeedItem[]): FeedItem[] {
  if (!seen) return [];
  return items.filter((i) => !seen.has(i.id));
}

export function parseNotifPrefs(raw: string | null | undefined): NotifPrefs {
  if (!raw) return { ...DEFAULT_NOTIF_PREFS };
  try {
    const v = JSON.parse(raw) as Partial<NotifPrefs>;
    return { sound: v.sound === true, browser: v.browser === true };
  } catch {
    return { ...DEFAULT_NOTIF_PREFS };
  }
}

/** Plain-text body for a native browser notification (first paragraph, capped). */
export function browserBody(item: Pick<FeedItem, "body">, max = 140): string {
  const first = item.body.split("\n\n")[0].replace(/\s+/g, " ").trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

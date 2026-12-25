"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertOctagon, Bell, CheckCircle2, Info, Settings2, X } from "lucide-react";
import { markNotificationsRead, notificationFeed } from "@/actions/lifecycle";
import { Toggle } from "@/components/ui/primitives";
import { DEFAULT_NOTIF_PREFS, NOTIF_PREFS_KEY, browserBody, newNotifications, parseNotifPrefs, type FeedItem, type NotifPrefs } from "@/lib/notif-feed";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { collapseReadyNotices, plainNoticeTitle } from "@/lib/alert-rules";
import { TimeAgo } from "@/components/time-ago";
import type { DashNotice } from "./types";

const STYLE: Record<string, { box: string; icon: React.ReactNode }> = {
  danger: { box: "border-status-offline bg-bg-inset", icon: <AlertOctagon className="h-5 w-5 text-status-offline" /> },
  warning: { box: "border-status-pending bg-bg-inset", icon: <AlertOctagon className="h-5 w-5 text-status-pending" /> },
  success: { box: "border-border-subtle bg-bg-surface", icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" /> },
  info: { box: "border-border-subtle bg-bg-surface", icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" /> },
};

/** Unread in-app notices (payment overdue, renewals, deletions) shown on top of the dashboard. */
export function NoticeList({ notices }: { notices: DashNotice[] }) {
  const { t } = useT();
  const [items, setItems] = useState(notices);
  if (!items.length) return null;
  return (
    <div className="space-y-2" aria-label={t("dash.notices")}>
      {items.map((n) => {
        const st = STYLE[n.level] ?? STYLE.info;
        return (
          <div key={n.id} role={n.level === "danger" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-2xl border p-4", st.box)}>
            {st.icon}
            <div className="min-w-0 flex-1">
              <div dir="auto" className="font-semibold text-text-primary">{plainNoticeTitle(n.title)}</div>
              <p dir="auto" className="mt-0.5 whitespace-pre-line text-sm text-text-secondary">{n.body.split("\n\n")[0]}</p>
              <div className="mt-2 flex items-center gap-3 text-xs text-text-secondary">
                <TimeAgo date={n.createdAt} />
                {n.link && <Link href={n.link} className="font-semibold text-text-primary underline-offset-2 hover:underline">{t("dash.open")}</Link>}
              </div>
            </div>
            <button
              className="rounded-lg p-1 text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
              aria-label={t("dash.dismissNotice")}
              onClick={() => {
                setItems((x) => x.filter((y) => y.id !== n.id));
                void markNotificationsRead(n.ids ?? [n.id]);
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Short two-note WebAudio chime (no audio file needed). Silent if the browser blocks audio. */
function playChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.3);
    });
    setTimeout(() => void ctx.close().catch(() => undefined), 800);
  } catch {
    /* audio unavailable */
  }
}

/** Bell with a popover: latest unread notices, "mark all read" and sound / browser-alert preferences. Polls every 30 s. */
export function NotificationBell({ count: initialCount }: { count: number }) {
  const { t } = useT();
  const [count, setCount] = useState(initialCount);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_NOTIF_PREFS);
  const [perm, setPerm] = useState<string>("default");
  const seen = useRef<Set<string> | null>(null);
  const prefsRef = useRef(prefs);
  const box = useRef<HTMLDivElement>(null);
  prefsRef.current = prefs;

  useEffect(() => {
    setPrefs(parseNotifPrefs(localStorage.getItem(NOTIF_PREFS_KEY)));
    setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const feed = await notificationFeed();
        if (!alive) return;
        const fresh = newNotifications(seen.current, feed.items);
        seen.current = new Set(feed.items.map((i) => i.id).concat(Array.from(seen.current ?? [])));
        setCount(feed.count);
        setItems(feed.items);
        if (fresh.length) {
          if (prefsRef.current.sound) playChime();
          if (prefsRef.current.browser && typeof Notification !== "undefined" && Notification.permission === "granted") {
            for (const n of fresh.slice(0, 3)) {
              try {
                new Notification(n.title, { body: browserBody(n), tag: n.id });
              } catch {
                /* some browsers only allow notifications from a service worker */
              }
            }
          }
        }
      } catch {
        /* offline: try again next tick */
      }
    };
    void poll();
    const t = setInterval(poll, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const save = (next: NotifPrefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const toggleBrowser = async (on: boolean) => {
    if (!on) return save({ ...prefs, browser: false });
    if (typeof Notification === "undefined") return;
    const result = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    setPerm(result);
    save({ ...prefs, browser: result === "granted" });
  };

  return (
    <div className="relative" ref={box}>
      <button type="button" data-testid="notification-bell" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-inset text-text-secondary hover:text-text-primary lg:h-9 lg:w-9" aria-label={t("dash.unread", { n: count })}>
        <Bell className="h-4 w-4" />
        {count > 0 && <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-status-offline px-1 text-[10px] font-semibold tabular-nums text-text-primary">{count > 99 ? "99+" : count}</span>}
      </button>
      {open && (
        <div data-testid="notification-popover" className="absolute end-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden glass-elevated rounded-xl">
          <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2.5">
            <span className="text-sm font-semibold text-text-primary">{t("dash.notifications")}</span>
            {count > 0 && (
              <button
                type="button"
                className="text-xs text-text-primary hover:underline"
                onClick={() => {
                  setItems([]);
                  setCount(0);
                  void markNotificationsRead();
                }}
              >
                {t("dash.markAllRead")}
              </button>
            )}
          </div>
          <ul className="max-h-72 overflow-y-auto scrollbar-thin">
            {collapseReadyNotices(items).map((n) => (
              <li key={n.id} className="border-b border-border-subtle px-4 py-2.5 last:border-0">
                <div dir="auto" className="text-sm font-medium text-text-primary">{plainNoticeTitle(n.title)}</div>
                <p dir="auto" className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{browserBody(n, 160)}</p>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-text-muted">
                  <TimeAgo date={n.createdAt} />
                  {n.link && <Link href={n.link} onClick={() => setOpen(false)} className="text-text-primary hover:underline">{t("dash.open")}</Link>}
                </div>
              </li>
            ))}
            {!items.length && <li className="px-4 py-6 text-center text-sm text-text-muted">{t("dash.caughtUp")}</li>}
          </ul>
          <div className="space-y-2.5 border-t border-border-subtle bg-bg-inset px-4 py-3" data-testid="notification-settings">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted"><Settings2 className="h-3 w-3" /> {t("dash.alerts")}</div>
            <Toggle checked={prefs.sound} onChange={(v) => { save({ ...prefs, sound: v }); if (v) playChime(); }} label={t("dash.sound")} />
            <Toggle checked={prefs.browser && perm === "granted"} disabled={perm === "unsupported" || perm === "denied"} onChange={(v) => void toggleBrowser(v)} label={t("dash.browserNotif")} />
            {perm === "denied" && <p className="text-[11px] text-status-pending">{t("dash.notifBlocked")}</p>}
            {perm === "unsupported" && <p className="text-[11px] text-text-muted">{t("dash.notifUnsupported")}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

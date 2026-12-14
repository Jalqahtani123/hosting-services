"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertOctagon, Bell, CheckCircle2, Info, X } from "lucide-react";
import { markNotificationsRead } from "@/actions/lifecycle";
import { cn } from "@/lib/utils";
import { TimeAgo } from "@/components/time-ago";
import type { DashNotice } from "./types";

const STYLE: Record<string, { box: string; icon: React.ReactNode }> = {
  danger: { box: "border-red-500/40 bg-red-500/10", icon: <AlertOctagon className="h-5 w-5 text-red-400" /> },
  warning: { box: "border-amber-500/40 bg-amber-500/10", icon: <AlertOctagon className="h-5 w-5 text-amber-400" /> },
  success: { box: "border-emerald-500/40 bg-emerald-500/10", icon: <CheckCircle2 className="h-5 w-5 text-emerald-400" /> },
  info: { box: "border-sky-500/40 bg-sky-500/10", icon: <Info className="h-5 w-5 text-sky-400" /> },
};

/** Unread in-app notices (payment overdue, renewals, deletions) shown on top of the dashboard. */
export function NoticeList({ notices }: { notices: DashNotice[] }) {
  const [items, setItems] = useState(notices);
  if (!items.length) return null;
  return (
    <div className="space-y-2" aria-label="Notices">
      {items.map((n) => {
        const st = STYLE[n.level] ?? STYLE.info;
        return (
          <div key={n.id} role={n.level === "danger" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-2xl border p-4", st.box)}>
            {st.icon}
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-white">{n.title}</div>
              <p className="mt-0.5 whitespace-pre-line text-sm text-zinc-300">{n.body.split("\n\n")[0]}</p>
              <div className="mt-2 flex items-center gap-3 text-xs text-zinc-400">
                <TimeAgo date={n.createdAt} />
                {n.link && <Link href={n.link} className="font-semibold text-white underline-offset-2 hover:underline">Open →</Link>}
              </div>
            </div>
            <button
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="Dismiss notice"
              onClick={() => {
                setItems((x) => x.filter((y) => y.id !== n.id));
                void markNotificationsRead([n.id]);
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

export function NotificationBell({ count }: { count: number }) {
  return (
    <Link href="/dashboard" className="relative rounded-xl border border-white/10 bg-white/5 p-2 text-zinc-300 hover:text-white" aria-label={`${count} unread notices`}>
      <Bell className="h-4 w-4" />
      {count > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{count}</span>}
    </Link>
  );
}

"use client";

import { useEffect, useState } from "react";
import { dateTime, timeAgo } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";

/**
 * Relative time ("5m ago") that is hydration-safe: the server and first client render
 * show the absolute Qatar time, then it switches to relative time and refreshes every 30 s.
 */
export function TimeAgo({ date, className }: { date: Date | string; className?: string }) {
  const { t, lang } = useT();
  const [mounted, setMounted] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    setMounted(true);
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const iso = typeof date === "string" ? date : date.toISOString();
  return (
    <time dateTime={iso} title={`${dateTime(date, lang)} (${t("time.doha")})`} className={className}>
      {mounted ? timeAgo(date, lang) : dateTime(date, lang)}
    </time>
  );
}

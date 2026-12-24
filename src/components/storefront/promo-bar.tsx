"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Tag } from "lucide-react";
import { translate, type Lang } from "@/lib/i18n-dict";
import { formatCountdown } from "@/lib/promo-queue";

/** Hydration-safe ticking countdown: renders nothing on the server, starts after mount, hides itself at 0. */
function PromoCountdown({ expiresAt, lang, onDone }: { expiresAt: string; lang: Lang; onDone: () => void }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const end = new Date(expiresAt).getTime();
    const tick = () => {
      const r = end - Date.now();
      if (r <= 0) onDone();
      setLeft(Math.max(0, r));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt, onDone]);
  if (left === null || left <= 0) return null;
  return (
    <span data-testid="promo-countdown" className="inline-flex items-center gap-1 rounded-full bg-status-pending/15 px-2 py-0.5 text-xs tabular-nums" aria-label={translate(lang, "promo.endsIn")}>
      <span>{translate(lang, "promo.endsIn")}</span>
      <span className="font-mono">{formatCountdown(left)}</span>
    </span>
  );
}

/** Admin-configurable promo strip tied to a limited-use promo code (hidden once the code runs out). */
export function PromoBar({ text, code, left, lang, expiresAt = null }: { text: string; code: string | null; left: number | null; lang: Lang; expiresAt?: string | null }) {
  const [copied, setCopied] = useState(false);
  const [expired, setExpired] = useState(false);
  if (expired) return null;
  return (
    <div data-testid="promo-bar" className="border-b border-status-pending/15 bg-status-pending/[0.08] text-text-primary">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-sm font-medium">
        <Tag className="h-4 w-4 shrink-0 text-text-secondary" />
        <span><bdi dir="auto">{text}</bdi></span>
        {code && (
          <button
            type="button"
            className="inline-flex items-center gap-1 num min-h-7 rounded-md bg-status-pending/15 px-2 py-0.5 text-xs text-text-primary hover:bg-status-pending/25"
            onClick={() => {
              void navigator.clipboard?.writeText(code).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            aria-label={`${translate(lang, "promo.use")} ${code}`}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} {copied ? translate(lang, "promo.copied") : <bdi dir="ltr">{code}</bdi>}
          </button>
        )}
        {expiresAt && <PromoCountdown expiresAt={expiresAt} lang={lang} onDone={() => setExpired(true)} />}
        {left !== null && <span className="rounded-full bg-status-pending/15 px-2 py-0.5 text-xs tabular-nums">{translate(lang, "promo.left", { n: left })}</span>}
      </div>
    </div>
  );
}

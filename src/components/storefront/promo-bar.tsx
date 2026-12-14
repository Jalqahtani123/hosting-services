"use client";

import { useState } from "react";
import { Check, Copy, Tag } from "lucide-react";
import { translate, type Lang } from "@/lib/i18n-dict";

/** Admin-configurable promo strip tied to a limited-use promo code (hidden once the code runs out). */
export function PromoBar({ text, code, left, lang }: { text: string; code: string | null; left: number | null; lang: Lang }) {
  const [copied, setCopied] = useState(false);
  return (
    <div data-testid="promo-bar" className="bg-gradient-to-r from-brand/90 to-accent/90 text-zinc-950">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-sm font-semibold">
        <Tag className="h-4 w-4 shrink-0" />
        <span>{text}</span>
        {code && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md bg-zinc-950/85 px-2 py-0.5 font-mono text-xs text-white hover:bg-zinc-950"
            onClick={() => {
              void navigator.clipboard?.writeText(code).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            aria-label={`${translate(lang, "promo.use")} ${code}`}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} {copied ? translate(lang, "promo.copied") : code}
          </button>
        )}
        {left !== null && <span className="rounded-full bg-zinc-950/15 px-2 py-0.5 text-xs tabular-nums">{translate(lang, "promo.left", { n: left })}</span>}
      </div>
    </div>
  );
}

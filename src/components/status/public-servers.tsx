"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { PublicServer, StatusPayload } from "@/lib/status-public";
import { cn } from "@/lib/utils";
import { translate, type Lang } from "@/lib/i18n-dict";

const REFRESH_MS = 30_000;
const STATE_BADGE: Record<PublicServer["state"], string> = {
  online: "border-status-online/25 bg-status-online/10 text-status-online",
  starting: "border-status-pending/25 bg-status-pending/10 text-status-pending",
  offline: "border-status-pending/15 bg-status-pending/[0.06] text-text-secondary",
};

/** Clipboard API with a textarea fallback for non-secure contexts / older browsers. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const done = document.execCommand("copy");
    ta.remove();
    return done;
  } catch {
    return false;
  }
}

function CopyAddress({ address, lang }: { address: string; lang: Lang }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <button
      type="button"
      className="btn-ghost min-h-11 w-full justify-between gap-2 px-3 text-start"
      aria-label={copied ? translate(lang, "status.copiedAria") : translate(lang, "status.copyAria", { address })}
      onClick={async () => {
        if (!(await copyText(address))) return;
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1800);
      }}
    >
      <span className="min-w-0 truncate font-mono text-sm" dir="ltr">{address}</span>
      <span className="relative inline-flex h-4 w-4 flex-none items-center justify-center" aria-hidden>
        <Copy className={cn("absolute h-4 w-4 transition-opacity duration-150 motion-reduce:transition-none", copied ? "opacity-0" : "opacity-100")} />
        <Check className={cn("absolute h-4 w-4 text-text-primary transition-opacity duration-150 motion-reduce:transition-none", copied ? "opacity-100" : "opacity-0")} />
      </span>
      <span className="sr-only" role="status">{copied ? translate(lang, "status.copiedSr") : ""}</span>
    </button>
  );
}

/** Puts the "online/max" count in its own LTR isolate so "0/-" never flips in RTL; the unit text stays outside. */
function playersText(template: string, count: string) {
  const [before, after] = template.split("\u0001");
  return <>{before}<bdi dir="ltr">{count}</bdi>{after}</>;
}

export function PublicServers({ initial, lang = "en" }: { initial: StatusPayload; lang?: Lang }) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const [data, setData] = useState(initial);
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { headers: { accept: "application/json" } });
      if (res.ok) setData((await res.json()) as StatusPayload);
    } catch {
      // keep the last payload; the next tick retries
    }
  }, []);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [refresh]);

  return (
    <section aria-labelledby="public-servers-title" className="space-y-3" data-testid="public-servers">
      <h2 id="public-servers-title" className="text-lg font-medium tracking-tight text-text-primary">{tr("status.community")}</h2>
      {data.servers.length === 0 ? (
        <div className="border-y border-text-primary/[0.08] px-4 py-8 text-center">
          <p className="font-medium text-text-primary">{tr("status.noPublic")}</p>
          <p className="mt-1 text-sm text-text-secondary">{tr("status.noPublicHint")}</p>
        </div>
      ) : (
        <ul className="divide-y divide-text-primary/[0.06] border-y border-text-primary/[0.08]">
          {data.servers.map((s) => (
            <li key={s.address} className="flex min-w-0 flex-col gap-2 py-3.5" data-testid="public-server">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="live-dot" data-state={s.state} aria-hidden />
                  <h3 className="truncate font-medium text-text-primary">{s.name}</h3>
                  <span className={cn("badge border", STATE_BADGE[s.state])}>{tr(`status.state.${s.state}`)}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
                <span>{s.software} {s.version}</span>
                <span className="num tabular-nums" aria-label={tr("status.playersAria")}>{playersText(tr("status.players", { count: "\u0001" }), `${s.players}/${s.maxPlayers || "-"}`)}</span>
              </div>
              {s.motd && <p className="line-clamp-2 break-words text-sm text-text-secondary">{s.motd}</p>}
              <div className="sm:max-w-sm"><CopyAddress address={s.address} lang={lang} /></div>
              {s.bedrockPort !== null && <p className="text-xs text-text-secondary">{tr("status.bedrock", { port: s.bedrockPort })}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

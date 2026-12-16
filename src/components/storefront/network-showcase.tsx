"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { StoreNetworkMode } from "@/lib/store-types";
import { translate, type Lang } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import { NetworkIcon, safeAccent } from "./network-icons";

export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return {
    copied,
    copy(value: string) {
      const done = () => {
        setCopied(value);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(null), 1600);
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(done, done);
      else done();
    },
  };
}

export function NetworkModeCard({ mode, lang = "en", preview }: { mode: StoreNetworkMode; lang?: Lang; preview?: boolean }) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const { copied, copy } = useCopy();
  const accent = safeAccent(mode.accentColor);
  const ar = lang === "ar";
  const name = (ar && mode.nameAr) || mode.nameEn;
  const badge = (ar && mode.categoryBadgeAr) || mode.categoryBadgeEn;
  const desc = (ar && mode.descriptionAr) || mode.descriptionEn;
  const online = mode.online;
  return (
    <article data-testid={`network-card-${mode.slug}`} className="card flex min-w-0 flex-col gap-3 p-4 transition hover:border-white/20">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ background: `${accent}1f`, color: accent }}>
            <NetworkIcon name={mode.iconName} className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-white">{name}</h3>
            <span className="eyebrow block max-w-full truncate !text-[10px]">{badge}</span>
          </div>
        </div>
        <span
          className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold", online ? "text-emerald-300" : "text-amber-300")}
          data-status={online ? "online" : "maintenance"}
        >
          <span className={cn("h-2 w-2 rounded-full", online ? "bg-brand" : "bg-ember")} />
          {online ? tr("net.online") : tr("net.maintenance")}
        </span>
      </div>
      <p className="min-h-[2.5rem] text-sm leading-snug text-zinc-400">{desc}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
        <span>
          {tr("net.players")} <b className="num font-semibold text-zinc-200" dir="ltr">{online ? mode.onlinePlayers : 0} / {mode.maxPlayers}</b>
        </span>
        <span className="num" dir="ltr" title={tr("net.versions")}>{mode.supportedVersions}</span>
        {mode.isFeatured && <span className="badge bg-white/[0.07] text-zinc-300">{tr("net.featured")}</span>}
      </div>
      <button
        type="button"
        onClick={() => !preview && copy(mode.connectAddress)}
        className="card-2 mt-auto flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-start transition hover:border-white/25"
        aria-label={`${tr("net.copyIp")}: ${mode.connectAddress}`}
        data-testid={`network-copy-${mode.slug}`}
      >
        <code className="num min-w-0 truncate text-sm text-zinc-100" dir="ltr">{mode.connectAddress}</code>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-zinc-400">
          {copied === mode.connectAddress ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied === mode.connectAddress ? tr("net.copied") : tr("net.copyIp")}
        </span>
      </button>
    </article>
  );
}

export function NetworkShowcaseSection({
  modes,
  lang = "en",
  title,
  subtitle,
  preview,
  heading,
  hideMainCopy,
}: {
  modes: StoreNetworkMode[];
  lang?: Lang;
  title?: string;
  subtitle?: string;
  preview?: boolean;
  /** render the title as h1 (directory page) */
  heading?: boolean;
  /** the hero already shows the network IP with a copy button, so the header skips its own copy of it */
  hideMainCopy?: boolean;
}) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const { copied, copy } = useCopy();
  const total = modes.reduce((n, m) => n + (m.online ? m.onlinePlayers : 0), 0);
  const address = hideMainCopy ? "" : modes[0]?.connectAddress ?? "";
  const Title = heading ? "h1" : "h2";
  const header: ReactNode = (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        {title && <Title className="display text-2xl sm:text-4xl">{title}</Title>}
        {subtitle && <p className="mt-2 text-sm text-zinc-400 sm:text-base">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="network-total" data-total={total} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold text-zinc-200">
          <span className="dot-live" />
          <span className="num">{tr("net.playersOnline", { n: total })}</span>
          {address && <span className="num text-zinc-500" dir="ltr">{address}</span>}
        </span>
        {address && (
          <button
            type="button"
            onClick={() => !preview && copy(address)}
            className="btn-ghost min-h-11 rounded-full px-3 text-xs sm:min-h-9"
            data-testid="network-copy-main"
          >
            {copied === address ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied === address ? tr("net.copied") : tr("net.copyIp")}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <section id="network" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" data-testid="network-showcase">
      {header}
      {modes.length === 0 ? (
        <p className="text-center text-zinc-500">{tr("net.empty")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {modes.map((m) => (
            <NetworkModeCard key={m.id} mode={m} lang={lang} preview={preview} />
          ))}
        </div>
      )}
    </section>
  );
}

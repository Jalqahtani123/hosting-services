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
    <article
      data-testid={`network-card-${mode.slug}`}
      className="relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border bg-zinc-900/70 p-5 transition hover:-translate-y-0.5"
      style={{ borderColor: `${accent}66`, boxShadow: `0 0 32px -14px ${accent}` }}
    >
      <div className="pointer-events-none absolute -top-16 end-[-3rem] h-40 w-40 rounded-full opacity-20 blur-3xl" style={{ background: accent }} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: `${accent}26`, color: accent }}>
            <NetworkIcon name={mode.iconName} className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold text-white">{name}</h3>
            <span className="badge mt-0.5 max-w-full truncate" style={{ background: `${accent}22`, color: accent }}>{badge}</span>
          </div>
        </div>
        <span
          className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", online ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300")}
          data-status={online ? "online" : "maintenance"}
        >
          <span className="relative flex h-2 w-2">
            <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-75", online ? "bg-emerald-400" : "bg-amber-400")} />
            <span className={cn("relative inline-flex h-2 w-2 rounded-full", online ? "bg-emerald-400" : "bg-amber-400")} />
          </span>
          {online ? tr("net.online") : tr("net.maintenance")}
        </span>
      </div>
      <p className="relative min-h-[2.5rem] text-sm leading-relaxed text-zinc-300">{desc}</p>
      <div className="relative flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-zinc-300">
          {tr("net.players")}
          <b className="font-mono tabular-nums text-white" dir="ltr">{online ? mode.onlinePlayers : 0} / {mode.maxPlayers}</b>
        </span>
        <span className="badge bg-white/10 text-zinc-200" dir="ltr" title={tr("net.versions")}>{mode.supportedVersions}</span>
        {mode.isFeatured && <span className="badge bg-brand/15 text-brand">{tr("net.featured")}</span>}
      </div>
      <button
        type="button"
        onClick={() => !preview && copy(mode.connectAddress)}
        className="relative mt-auto flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/60 px-3 py-2 text-start transition hover:border-white/30"
        aria-label={`${tr("net.copyIp")}: ${mode.connectAddress}`}
        data-testid={`network-copy-${mode.slug}`}
      >
        <code className="truncate font-mono text-sm text-white" dir="ltr">{mode.connectAddress}</code>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold" style={{ color: accent }}>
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
    <div className="mx-auto mb-8 max-w-2xl text-center">
      {title && <Title className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{title}</Title>}
      {subtitle && <p className="mt-3 text-zinc-400">{subtitle}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <span data-testid="network-total" data-total={total} className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-sm font-semibold text-emerald-300">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </span>
          <span className="tabular-nums">{tr("net.playersOnline", { n: total })}</span>
          {address && <span className="text-emerald-200/70" dir="ltr">• {address}</span>}
        </span>
        {address && (
          <button
            type="button"
            onClick={() => !preview && copy(address)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-white/30"
            data-testid="network-copy-main"
          >
            {copied === address ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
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
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {modes.map((m) => (
            <NetworkModeCard key={m.id} mode={m} lang={lang} preview={preview} />
          ))}
        </div>
      )}
    </section>
  );
}

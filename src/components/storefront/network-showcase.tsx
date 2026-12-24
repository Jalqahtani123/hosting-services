"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { StoreNetworkMode } from "@/lib/store-types";
import { translate, type Lang } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import { NetworkIcon } from "./network-icons";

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

/** One compact row of the network list: name, players, versions, status. Only the featured row carries a copy-IP button. */
export function NetworkModeCard({ mode, lang = "en", preview }: { mode: StoreNetworkMode; lang?: Lang; preview?: boolean }) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const { copied, copy } = useCopy();
  const ar = lang === "ar";
  const name = (ar && mode.nameAr) || mode.nameEn;
  const badge = (ar && mode.categoryBadgeAr) || mode.categoryBadgeEn;
  const desc = (ar && mode.descriptionAr) || mode.descriptionEn;
  const online = mode.online;
  return (
    <article data-testid={`network-card-${mode.slug}`} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 bg-bg-surface px-4 py-3.5 transition-colors duration-150 hover:bg-bg-elevated sm:flex-nowrap">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center text-text-muted">
        <NetworkIcon name={mode.iconName} className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate font-medium text-text-primary">{name}</h3>
          {badge && <span className="eyebrow hidden shrink-0 !text-[10px] sm:inline">{badge}</span>}
          {mode.isFeatured && <span className="badge shrink-0 border border-border-subtle bg-accent-muted text-accent-hover">{tr("net.featured")}</span>}
        </div>
        {desc && <p className="mt-0.5 line-clamp-1 text-xs text-text-secondary">{desc}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-4 text-xs text-text-secondary">
        <span className="hidden num sm:inline" dir="ltr" title={tr("net.versions")}>{mode.supportedVersions}</span>
        <span title={tr("net.players")}>
          <b className="num font-semibold text-text-primary" dir="ltr">{online ? mode.onlinePlayers : 0} / {mode.maxPlayers}</b>
        </span>
        <span
          className={cn("inline-flex items-center gap-1.5 font-semibold", online ? "text-text-primary" : "text-status-pending")}
          data-status={online ? "online" : "maintenance"}
        >
          <span className={cn("h-2 w-2 rounded-full", online ? "bg-status-online" : "bg-text-muted")} />
          {online ? tr("net.online") : tr("net.maintenance")}
        </span>
      </div>
      {mode.isFeatured && (
        <button
          type="button"
          onClick={() => !preview && copy(mode.connectAddress)}
          className="btn-sand-ghost min-h-11 shrink-0 rounded-full px-3 text-xs sm:min-h-9"
          aria-label={`${tr("net.copyIp")}: ${mode.connectAddress}`}
          data-testid={`network-copy-${mode.slug}`}
        >
          {copied === mode.connectAddress ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied === mode.connectAddress ? tr("net.copied") : tr("net.copyIp")}
        </button>
      )}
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
        {subtitle && <p className="mt-2 text-sm text-text-secondary sm:text-base">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="network-total" data-total={total} className="pill-sand inline-flex min-h-9 max-w-full items-center gap-2 px-3.5 text-sm font-medium text-text-primary">
          <span className="dot-live" />
          <span className="num">{tr("net.playersOnline", { n: total })}</span>
          {address && <span className="num text-text-secondary" dir="ltr">{address}</span>}
        </span>
        {address && (
          <button
            type="button"
            onClick={() => !preview && copy(address)}
            className="btn-sand-ghost min-h-11 rounded-full px-3 text-xs sm:min-h-9"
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
    <section id="network" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16" data-testid="network-showcase">
      {header}
      {modes.length === 0 ? (
        <p className="text-center text-text-secondary">{tr("net.empty")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border-subtle bg-border-subtle">
          {modes.map((m) => (
            <NetworkModeCard key={m.id} mode={m} lang={lang} preview={preview} />
          ))}
        </div>
      )}
    </section>
  );
}

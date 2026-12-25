"use client";

import { useT } from "@/components/i18n-provider";
/** Skeleton loaders shown by route-level loading.tsx files while server components stream in. */

export function Bone({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function PageSkeleton({ kpis = 4, rows = 6, title = true }: { kpis?: number; rows?: number; title?: boolean }) {
  const { t } = useT();
  return (
    <div className="space-y-6" role="status" aria-label={t("panel.loading")}>
      {title && <Bone className="h-8 w-56" />}
      {kpis > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: kpis }, (_, i) => <Bone key={i} className="h-28" />)}
        </div>
      )}
      <div className="card card-pad space-y-3">
        <Bone className="h-5 w-40" />
        {Array.from({ length: rows }, (_, i) => <Bone key={i} className="h-10" />)}
      </div>
      <span className="sr-only">{t("ui.loadingEllipsis")}</span>
    </div>
  );
}

export function ServerPanelSkeleton() {
  const { t } = useT();
  return (
    <div className="flex min-h-screen" role="status" aria-label={t("ui.loadingServer")}>
      <div className="hidden w-60 shrink-0 space-y-2 border-r border-border-subtle p-3 lg:block">
        {Array.from({ length: 14 }, (_, i) => <Bone key={i} className="h-9" />)}
      </div>
      <div className="flex-1 space-y-4 p-4 lg:p-6">
        <Bone className="h-20" />
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-4">
            <Bone className="h-[30rem]" />
            <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <Bone key={i} className="h-28" />)}</div>
          </div>
          <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Bone key={i} className="h-24" />)}</div>
        </div>
      </div>
      <span className="sr-only">{t("ui.loadingEllipsis")}</span>
    </div>
  );
}

/** Storefront pages: hero strip + card grid. */
export function StoreSkeleton({ cards = 6, hero = true }: { cards?: number; hero?: boolean }) {
  const { t } = useT();
  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10" role="status" aria-label={t("panel.loading")}>
      {hero && (
        <div className="space-y-4 py-6 text-center">
          <Bone className="mx-auto h-5 w-40" />
          <Bone className="mx-auto h-12 w-full max-w-xl" />
          <Bone className="mx-auto h-5 w-full max-w-md" />
          <div className="flex justify-center gap-3"><Bone className="h-11 w-40" /><Bone className="h-11 w-32" /></div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, i) => <Bone key={i} className="h-40" />)}
      </div>
      <span className="sr-only">{t("ui.loadingEllipsis")}</span>
    </div>
  );
}

/** Configurator / checkout style pages: form column + summary column. */
export function FormPageSkeleton() {
  const { t } = useT();
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-10 lg:grid-cols-[minmax(0,1fr)_340px]" role="status" aria-label={t("panel.loading")}>
      <div className="space-y-4">
        <Bone className="h-8 w-64" />
        {[0, 1, 2].map((i) => <Bone key={i} className="h-32" />)}
      </div>
      <Bone className="h-80" />
      <span className="sr-only">{t("ui.loadingEllipsis")}</span>
    </div>
  );
}

/** A single printable document (receipt). */
export function DocumentSkeleton() {
  const { t } = useT();
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-6" role="status" aria-label={t("panel.loading")}>
      <Bone className="h-8 w-48" />
      <Bone className="h-56" />
      <Bone className="h-10 w-40" />
      <span className="sr-only">{t("ui.loadingEllipsis")}</span>
    </div>
  );
}

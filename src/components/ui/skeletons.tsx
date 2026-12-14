/** Skeleton loaders shown by route-level loading.tsx files while server components stream in. */

export function Bone({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function PageSkeleton({ kpis = 4, rows = 6, title = true }: { kpis?: number; rows?: number; title?: boolean }) {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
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
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export function ServerPanelSkeleton() {
  return (
    <div className="flex min-h-screen" role="status" aria-label="Loading server">
      <div className="hidden w-60 shrink-0 space-y-2 border-r border-white/5 p-3 lg:block">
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
      <span className="sr-only">Loading…</span>
    </div>
  );
}

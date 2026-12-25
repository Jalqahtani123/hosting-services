"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Link2, Search } from "lucide-react";
import { browseAddonsAction } from "@/actions/tools";
import { CATEGORIES, looksLikeLink, type AddonCategory, type ProjectType, type SourceFilter, type SourceProject } from "@/lib/addon-sources";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/primitives";
import { useT } from "@/components/i18n-provider";

const SOURCES: { id: SourceFilter; label: string }[] = [
  { id: "all", label: "All Sources" },
  { id: "modrinth", label: "Modrinth" },
  { id: "curseforge", label: "CurseForge" },
];

/** Search box, source switcher, category pills and the card grid. Popular projects load as soon as it opens; cards come from `renderCard`. */
export function AddonGrid({
  serverId, projectType, modded, showCategories = true, placeholder, renderCard,
}: {
  serverId: string;
  projectType: ProjectType;
  modded: boolean;
  showCategories?: boolean;
  placeholder: string;
  renderCard: (p: SourceProject) => ReactNode;
}) {
  const { t: tr } = useT();
  const [source, setSource] = useState<SourceFilter>("all");
  const [category, setCategory] = useState<AddonCategory>("popular");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [projects, setProjects] = useState<SourceProject[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), looksLikeLink(query) ? 0 : 350);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let live = true;
    setProjects(null);
    void browseAddonsAction(serverId, { projectType, category, source, query: debounced }).then((r) => {
      if (!live) return;
      if (r.ok) {
        setProjects(r.data?.projects ?? []);
        setNotes(r.data?.notes ?? []);
        setError(null);
      } else {
        setProjects([]);
        setNotes([]);
        setError(r.error);
      }
    });
    return () => {
      live = false;
    };
  }, [serverId, projectType, category, source, debounced]);

  const cats = CATEGORIES.filter((c) => (c.id !== "modpacks" || modded) && showCategories);
  const pill = (active: boolean) => cn("min-h-8 shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition", active ? "border-border-strong bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary hover:text-text-primary");
  const loading = projects === null;

  return (
    <div className="space-y-3" data-testid="addon-browse">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          {looksLikeLink(query) ? <Link2 className="absolute start-3 top-2.5 h-4 w-4 text-accent-fg" /> : <Search className="absolute start-3 top-2.5 h-4 w-4 text-text-secondary" />}
          <input className="input ps-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} aria-label={tr("panel.addons.searchAria")} data-testid="addon-search" autoComplete="off" spellCheck={false} />
        </div>
        <div className="inline-flex shrink-0 self-start rounded-lg border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-0.5 text-xs" role="tablist" aria-label={tr("panel.addons.source")}>
          {SOURCES.map((s) => (
            <button key={s.id} role="tab" aria-selected={source === s.id} data-testid={`addon-source-${s.id}`} onClick={() => setSource(s.id)} className={cn("min-h-8 whitespace-nowrap rounded-md px-3 py-1 font-medium transition", source === s.id ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary")}>
              {s.id === "all" ? tr("panel.addons.allSources") : s.label}
            </button>
          ))}
        </div>
      </div>
      {cats.length > 0 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-thin" role="tablist" aria-label={tr("panel.addons.category")}>
          {cats.map((c) => (
            <button key={c.id} role="tab" aria-selected={category === c.id} data-testid={`addon-cat-${c.id}`} onClick={() => setCategory(c.id)} className={pill(category === c.id)}>{tr(`panel.addons.cat.${c.id}`)}</button>
          ))}
        </div>
      )}
      {notes.map((n) => <p key={n} className="rounded-xl bg-status-pending/10 px-4 py-2 text-xs text-status-pending">{n}</p>)}
      {error && <p className="rounded-xl bg-status-pending/10 px-4 py-2 text-sm text-status-pending">{error}</p>}
      <div className="stagger-in grid gap-3 md:grid-cols-2" data-testid="addon-results" aria-busy={loading}>
        {loading && [0, 1, 2, 3].map((i) => <div key={i} className="h-44 animate-pulse motion-reduce:animate-none rounded-2xl bg-bg-elevated" />)}
        {projects?.map((p) => renderCard(p))}
      </div>
      {projects?.length === 0 && !error && (
        <EmptyState icon={<Search className="h-6 w-6" />} title={tr("panel.addons.nothing")} testId="addon-empty">
          {tr("panel.addons.nothingBody")}
        </EmptyState>
      )}
    </div>
  );
}

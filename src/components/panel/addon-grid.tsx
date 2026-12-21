"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Link2, Search } from "lucide-react";
import { browseAddonsAction } from "@/actions/tools";
import { CATEGORIES, looksLikeLink, type AddonCategory, type ProjectType, type SourceFilter, type SourceProject } from "@/lib/addon-sources";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/primitives";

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
  const pill = (active: boolean) => cn("min-h-8 shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition", active ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200" : "border-line text-zinc-300 hover:text-white");
  const loading = projects === null;

  return (
    <div className="space-y-3" data-testid="addon-browse">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          {looksLikeLink(query) ? <Link2 className="absolute left-3 top-2.5 h-4 w-4 text-ice" /> : <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />}
          <input className="input pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} aria-label="Search or paste a Modrinth or CurseForge link" data-testid="addon-search" autoComplete="off" spellCheck={false} />
        </div>
        <div className="inline-flex shrink-0 self-start rounded-lg border border-line bg-black/20 shadow-[inset_0_1px_0_var(--glass-highlight)] p-0.5 text-xs" role="tablist" aria-label="Source">
          {SOURCES.map((s) => (
            <button key={s.id} role="tab" aria-selected={source === s.id} data-testid={`addon-source-${s.id}`} onClick={() => setSource(s.id)} className={cn("min-h-8 whitespace-nowrap rounded-md px-3 py-1 font-medium transition", source === s.id ? "bg-white/15 text-white" : "text-zinc-300 hover:text-white")}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {cats.length > 0 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-thin" role="tablist" aria-label="Category">
          {cats.map((c) => (
            <button key={c.id} role="tab" aria-selected={category === c.id} data-testid={`addon-cat-${c.id}`} onClick={() => setCategory(c.id)} className={pill(category === c.id)}>{c.label}</button>
          ))}
        </div>
      )}
      {notes.map((n) => <p key={n} className="rounded-xl bg-ember/10 px-4 py-2 text-xs text-amber-200">{n}</p>)}
      {error && <p className="rounded-xl bg-ember/10 px-4 py-2 text-sm text-amber-300">{error}</p>}
      <div className="stagger-in grid gap-3 md:grid-cols-2" data-testid="addon-results" aria-busy={loading}>
        {loading && [0, 1, 2, 3].map((i) => <div key={i} className="h-44 animate-pulse motion-reduce:animate-none rounded-2xl bg-white/5" />)}
        {projects?.map((p) => renderCard(p))}
      </div>
      {projects?.length === 0 && !error && (
        <EmptyState icon={<Search className="h-6 w-6" />} title="Nothing found" testId="addon-empty">
          Nothing matches this server version. Try another category or source, or paste a project link.
        </EmptyState>
      )}
    </div>
  );
}

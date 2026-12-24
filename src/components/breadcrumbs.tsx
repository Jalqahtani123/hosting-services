"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { buildCrumbs } from "@/lib/command-search";

/** Header breadcrumb built from the current path. `names` maps opaque id segments to readable names. */
export function Breadcrumbs({ names }: { names?: Record<string, string> }) {
  const pathname = usePathname();
  const crumbs = buildCrumbs(pathname, names);
  return (
    <nav aria-label="Breadcrumb" data-testid="breadcrumbs" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-sm text-text-muted">
        {crumbs.map((c, i) => (
          <li key={i} className="flex min-w-0 items-center gap-1">
            {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 rtl:rotate-180" />}
            {c.href ? <Link href={c.href} className="truncate hover:text-text-secondary">{c.label}</Link> : <span className="truncate text-text-secondary" aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

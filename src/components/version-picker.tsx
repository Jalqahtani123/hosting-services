"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { Software } from "@prisma/client";
import { checkJava, imageJava, recommendedJava } from "@/lib/java";
import { defaultVersionOf, filterVersions, staticVersions, type CatalogBuild, type VersionCatalog } from "@/lib/version-catalog-core";

type Remote = VersionCatalog & { builds?: CatalogBuild[]; officialJava?: number | null };

/**
 * Software-aware version chooser shared by the order wizard and the panel's version switcher:
 * Version (newest first, searchable, stable only by default) -> Build (newest stable is installed automatically).
 * Falls back to the built-in list while loading or when the catalog endpoint is unreachable.
 */
export function VersionPicker({
  software,
  value,
  onChange,
  label = "Version",
  testId = "version-select",
  canRefresh = true,
}: {
  software: Software;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  testId?: string;
  canRefresh?: boolean;
}) {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [query, setQuery] = useState("");
  const [older, setOlder] = useState(false);
  const [snapshots, setSnapshots] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [extra, setExtra] = useState<{ builds: CatalogBuild[]; officialJava: number | null }>({ builds: [], officialJava: null });

  const load = useCallback(
    async (version?: string, init?: RequestInit) => {
      const url = `/api/catalog/versions?software=${software}${version ? `&version=${encodeURIComponent(version)}` : ""}`;
      const res = await fetch(url, init);
      const body = (await res.json().catch(() => null)) as (Remote & { error?: string }) | null;
      if (!res.ok || !body || body.error) throw new Error(body?.error ?? "Could not load the version list");
      return body;
    },
    [software],
  );

  // the list follows the software ...
  useEffect(() => {
    let live = true;
    setRemote(null);
    setMessage(null);
    load()
      .then((b) => live && setRemote(b))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [load]);

  // ... the build line and Mojang's official Java follow the chosen version
  useEffect(() => {
    let live = true;
    setExtra({ builds: [], officialJava: null });
    if (!value) return;
    load(value)
      .then((b) => live && setExtra({ builds: b.builds ?? [], officialJava: b.officialJava ?? null }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [load, value]);

  const list = useMemo(() => remote?.versions ?? staticVersions(software), [remote, software]);
  const shown = useMemo(() => {
    const f = filterVersions(list, { query, includeOlder: older, includeSnapshots: snapshots });
    // the selected version stays selectable even when a filter would hide it
    return f.some((v) => v.id === value) || !value ? f : [...(list.filter((v) => v.id === value)), ...f];
  }, [list, query, older, snapshots, value]);
  const hasOlder = list.some((v) => v.channel === "old");
  const hasSnapshots = list.some((v) => v.channel === "snapshot");
  const builds = extra.builds;
  const latestStable = builds.find((b) => b.channel === "stable") ?? builds[0];
  const fallbackDefault = defaultVersionOf(list);

  // keep the selection valid when the software (and so the list) changes
  useEffect(() => {
    // only a live / cached list is authoritative; the built-in list never overrides what the customer already has
    if (!remote || remote.state === "static") return;
    if (!value || !list.some((v) => v.id === value)) {
      const next = fallbackDefault;
      if (next && next !== value) onChange(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  async function refresh() {
    setBusy(true);
    setMessage(null);
    try {
      setRemote(await load(undefined, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ software }) }));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not refresh");
    } finally {
      setBusy(false);
    }
  }

  const java = value ? checkJava(recommendedJava(value, software), value, software) : null;
  const official = extra.officialJava ? imageJava(extra.officialJava) : null;

  return (
    <div className="w-full space-y-2" data-testid="version-picker">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block w-full sm:w-52">
          <span className="label">{label}</span>
          <select className="input num min-h-11" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} dir="ltr">
            {shown.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id}
                {v.channel === "snapshot" ? " (snapshot)" : v.channel === "old" ? " (very old)" : ""}
              </option>
            ))}
          </select>
        </label>
        {list.length > 12 && (
          <label className="block w-full sm:w-40">
            <span className="label">Search</span>
            <input className="input min-h-11" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. 1.20" dir="ltr" data-testid="version-search" />
          </label>
        )}
        {canRefresh && (
          <button type="button" className="btn-ghost min-h-11" onClick={refresh} disabled={busy} aria-label="Refresh version list" data-testid="version-refresh">
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Refresh
          </button>
        )}
      </div>
      {(hasOlder || hasSnapshots) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
          {hasOlder && (
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={older} onChange={(e) => setOlder(e.target.checked)} data-testid="toggle-older" /> Older versions</label>
          )}
          {hasSnapshots && (
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={snapshots} onChange={(e) => setSnapshots(e.target.checked)} data-testid="toggle-snapshots" /> Snapshots / experimental</label>
          )}
        </div>
      )}
      <p className="text-xs" data-testid="catalog-state">
        <span
          className={`badge border border-line ${remote?.state === "live" ? "bg-emerald-500/10 text-emerald-300" : remote?.state === "cache" ? "bg-white/[0.10] text-zinc-100 border-white/25" : "border-dashed bg-transparent text-white/58"}`}
          title={remote?.state === "live" ? "Fetched from the official source just now" : remote?.state === "cache" ? "Recently fetched list, refreshed regularly" : "Built-in list, shown while the live list loads or is unreachable"}
        >
          {remote?.state === "live" ? "Live catalog" : remote?.state === "cache" ? "Cached catalog" : "Built-in catalog"}
        </span>
      </p>
      {latestStable && (
        <p className="text-xs text-zinc-500 sf:text-zinc-400" data-testid="build-line">
          Build: the newest stable build (#{latestStable.id}) is installed automatically.
        </p>
      )}
      {(remote?.note || message) && <p className="text-xs text-amber-300" data-testid="catalog-note">{message ?? remote?.note}</p>}
      {official && java && official > recommendedJava(value, software) && (
        <p className="text-xs text-amber-300">Mojang lists Java {official} for this version. Pick Java {official} under Java Runtime after creating the server.</p>
      )}
      {java && java.level !== "ok" && <p className="text-xs text-amber-300">{java.message}</p>}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { Software } from "@prisma/client";
import { checkJava, imageJava, recommendedJava } from "@/lib/java";
import { translate, type Lang } from "@/lib/i18n-dict";
import { localizeCatalogNote } from "@/lib/catalog-note-i18n";
import { localizeJavaMessage } from "@/lib/checkout-message-i18n";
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
  lang = "en",
  currentVersion,
}: {
  software: Software;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  testId?: string;
  canRefresh?: boolean;
  /** Language of the labels around the picker (default English; the panel switcher keeps English). */
  lang?: Lang;
  /** The version the server runs now: always selectable (even when the catalog no longer lists it) and never replaced by the catalog default. */
  currentVersion?: string;
}) {
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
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
      if (!res.ok || !body || body.error) throw new Error(body?.error ?? translate(lang, "ver.loadFail"));
      return body;
    },
    [software, lang],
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
    const withValue = f.some((v) => v.id === value) || !value ? f : [...(list.filter((v) => v.id === value)), ...f];
    // a stored version the catalog does not list (legacy ids) stays an option, so an untouched select never changes the server
    if (currentVersion && !withValue.some((v) => v.id === currentVersion)) return [{ id: currentVersion, channel: "stable" as const }, ...withValue];
    return withValue;
  }, [list, query, older, snapshots, value, currentVersion]);
  const currentUnlisted = !!currentVersion && !list.some((v) => v.id === currentVersion);
  const hasOlder = list.some((v) => v.channel === "old");
  const hasSnapshots = list.some((v) => v.channel === "snapshot");
  const builds = extra.builds;
  const latestStable = builds.find((b) => b.channel === "stable") ?? builds[0];
  const fallbackDefault = defaultVersionOf(list);

  // keep the selection valid when the software (and so the list) changes
  useEffect(() => {
    // only a live / cached list is authoritative; the built-in list never overrides what the customer already has
    if (!remote || remote.state === "static") return;
    if (currentVersion && value === currentVersion) return;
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
      setMessage(e instanceof Error ? e.message : tr("ver.refreshFail"));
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
                {currentUnlisted && v.id === currentVersion ? ` (${tr("ver.current")})` : ""}
                {v.channel === "snapshot" ? ` (${tr("ver.snapshot")})` : v.channel === "old" ? ` (${tr("ver.old")})` : ""}
              </option>
            ))}
          </select>
        </label>
        {list.length > 12 && (
          <label className="block w-full sm:w-40">
            <span className="label">{tr("ver.search")}</span>
            <input className="input min-h-11" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("cfg.eg", { n: "1.20" })} dir="ltr" data-testid="version-search" />
          </label>
        )}
        {canRefresh && (
          <button type="button" className="btn-ghost min-h-11" onClick={refresh} disabled={busy} aria-label={tr("ver.refreshAria")} data-testid="version-refresh">
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> {tr("ver.refresh")}
          </button>
        )}
      </div>
      {(hasOlder || hasSnapshots) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
          {hasOlder && (
            <label className="flex items-center gap-1.5 coarse:min-h-11"><input type="checkbox" checked={older} onChange={(e) => setOlder(e.target.checked)} data-testid="toggle-older" /> {tr("ver.older")}</label>
          )}
          {hasSnapshots && (
            <label className="flex items-center gap-1.5 coarse:min-h-11"><input type="checkbox" checked={snapshots} onChange={(e) => setSnapshots(e.target.checked)} data-testid="toggle-snapshots" /> {tr("ver.snapshots")}</label>
          )}
        </div>
      )}
      <p className="text-xs" data-testid="catalog-state">
        <span
          className={`badge border border-border-subtle ${remote?.state === "live" ? "bg-status-online/10 text-status-online" : remote?.state === "cache" ? "bg-text-primary/[0.10] text-text-primary border-text-primary/25" : "border-dashed bg-transparent text-text-secondary"}`}
          title={remote?.state === "live" ? tr("ver.tipLive") : remote?.state === "cache" ? tr("ver.tipCache") : tr("ver.tipStatic")}
        >
          {remote?.state === "live" ? tr("ver.live") : remote?.state === "cache" ? tr("ver.cache") : tr("ver.static")}
        </span>
      </p>
      {latestStable && (
        <p className="text-xs text-text-secondary" data-testid="build-line">
          {tr("ver.build", { id: latestStable.id })}
        </p>
      )}
      {(remote?.note || message) && <p className="text-xs text-status-pending" data-testid="catalog-note">{message ?? (remote?.note ? localizeCatalogNote(remote.note, lang) : null)}</p>}
      {official && java && official > recommendedJava(value, software) && (
        <p className="text-xs text-status-pending">{tr("ver.mojang", { n: official })}</p>
      )}
      {java && java.level !== "ok" && <p className="text-xs text-status-pending">{localizeJavaMessage(java.message, lang)}</p>}
    </div>
  );
}

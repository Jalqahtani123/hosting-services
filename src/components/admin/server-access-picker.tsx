"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Server } from "lucide-react";
import { listServerAccessOptions, type ServerAccessOption } from "@/actions/admin/users";
import { EmptyState, Toggle } from "@/components/ui/primitives";
import { accessSummaryLine, allowedIdSet, serverGroup, setAllServers, setServerCards, toggleServerCard, type ServerGroup } from "@/lib/staff-preview";
import type { StaffServerAccess } from "@/lib/staff-server-access";

const GROUPS: { id: ServerGroup; title: string }[] = [
  { id: "game", title: "Game servers" },
  { id: "proxy", title: "Proxies / network services" },
];

function dotState(status: string): "online" | "starting" | "off" {
  if (status === "RUNNING") return "online";
  if (status === "STARTING" || status === "INSTALLING") return "starting";
  return "off";
}

/**
 * Approved Services & Servers: a master "All servers" switch plus searchable cards grouped into game servers
 * and proxies / network services. Cards map to SELECTED + ids (NONE when nothing is allowed); no ids are typed.
 */
export function ServerAccessPicker({ value, onChange, disabled, presetLabel = "Staff" }: { value: StaffServerAccess; onChange: (next: StaffServerAccess) => void; disabled?: boolean; presetLabel?: string }) {
  const [options, setOptions] = useState<ServerAccessOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    void listServerAccessOptions().then((r) => (r.ok && r.data ? setOptions(r.data) : setError(r.ok ? "Could not load servers" : r.error)));
  }, []);

  const allIds = useMemo(() => (options ?? []).map((s) => s.id), [options]);
  const allowed = useMemo(() => allowedIdSet(value, allIds), [value, allIds]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (options ?? []).filter((s) => !needle || `${s.name} ${s.owner} ${s.software} ${s.port ?? ""}`.toLowerCase().includes(needle));
  }, [options, q]);
  const filteredIds = useMemo(() => filtered.map((s) => s.id), [filtered]);
  const isAll = value.serverAccessMode === "ALL";

  return (
    <fieldset className="glass-panel space-y-3 rounded-2xl p-3 sm:p-4" data-testid="server-access">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-text-secondary">Approved Services &amp; Servers</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div data-testid="server-access-ALL" className="[&>label]:min-h-11">
          <Toggle checked={isAll} disabled={disabled} onChange={(on) => onChange(setAllServers(on))} label="All servers" />
        </div>
        <p className="text-sm text-text-secondary tabular-nums" aria-live="polite" data-testid="server-access-summary">{accessSummaryLine(presetLabel, value, options?.length ?? value.allowedServerIds.length)}</p>
      </div>
      <p className="text-xs text-text-secondary">Servers you do not approve look like they do not exist to this staff member.</p>
      {error && <p className="text-xs text-status-offline">{error}</p>}
      {!options && !error && <p className="text-xs text-text-secondary">Loading servers…</p>}
      {options && options.length === 0 && <EmptyState icon={<Server className="h-6 w-6" />} title="No servers yet" testId="server-access-empty">Approved servers will appear here once servers exist.</EmptyState>}
      {options && options.length > 0 && (
        <div className="space-y-3" data-testid="server-access-list">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-text-secondary" />
              <input className="input min-h-11 pl-9" placeholder="Search by server, owner, software or port…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search servers" data-testid="server-access-search" />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <button type="button" className="btn-ghost min-h-11" disabled={disabled || filtered.length === 0} onClick={() => onChange(setServerCards(value, allIds, filteredIds, true))} data-testid="server-access-allow-all">Allow all{q.trim() ? " (filtered)" : ""}</button>
              <button type="button" className="btn-ghost min-h-11" disabled={disabled || filtered.length === 0} onClick={() => onChange(setServerCards(value, allIds, filteredIds, false))} data-testid="server-access-deny-all">Deny all{q.trim() ? " (filtered)" : ""}</button>
            </div>
          </div>
          {filtered.length === 0 && <p className="py-4 text-center text-xs text-text-secondary">No servers match.</p>}
          {GROUPS.map((g) => {
            const rows = filtered.filter((s) => serverGroup(s.software) === g.id);
            if (!rows.length) return null;
            return (
              <section key={g.id} aria-label={g.title} className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{g.title} <span className="tabular-nums">({rows.length})</span></h4>
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {rows.map((s) => {
                    const on = allowed.has(s.id);
                    return (
                      <li key={s.id} className="service-card flex min-w-0 items-center gap-3 p-3" data-allowed={on} data-testid={`server-card-${s.id}`}>
                        <span className="live-dot" data-state={dotState(s.status)} title={s.status} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text-primary">{s.name}</span>
                          <span className="flex min-w-0 items-center gap-2 text-xs text-text-secondary">
                            <span className="truncate">{s.owner}</span>
                            <span className="badge shrink-0 border border-border-subtle bg-bg-elevated text-text-secondary">{s.software}</span>
                          </span>
                        </span>
                        <span data-testid={`server-access-pick-${s.id}`} className="shrink-0 [&>label]:min-h-11">
                          <Toggle checked={on} disabled={disabled} onChange={(v) => onChange(toggleServerCard(value, allIds, s.id, v))} label={on ? "Allow" : "Deny"} ariaLabel={`${on ? "Allow" : "Deny"} ${s.name}`} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

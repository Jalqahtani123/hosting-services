"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { listServerAccessOptions, type ServerAccessOption } from "@/actions/admin/users";
import { SERVER_ACCESS_LABELS, SERVER_ACCESS_MODES, type ServerAccessMode, type StaffServerAccess } from "@/lib/staff-server-access";
import { cn } from "@/lib/utils";

/** None / Selected / All selector; with Selected a searchable checklist (name, owner, port) of every server. */
export function ServerAccessPicker({ value, onChange, disabled }: { value: StaffServerAccess; onChange: (next: StaffServerAccess) => void; disabled?: boolean }) {
  const [options, setOptions] = useState<ServerAccessOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const selected = useMemo(() => new Set(value.allowedServerIds), [value.allowedServerIds]);

  useEffect(() => {
    if (value.serverAccessMode !== "SELECTED" || options) return;
    void listServerAccessOptions().then((r) => (r.ok && r.data ? setOptions(r.data) : setError(r.ok ? "Could not load servers" : r.error)));
  }, [value.serverAccessMode, options]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (options ?? []).filter((s) => !needle || `${s.name} ${s.owner} ${s.port ?? ""}`.toLowerCase().includes(needle));
  }, [options, q]);

  function setMode(mode: ServerAccessMode) {
    onChange({ serverAccessMode: mode, allowedServerIds: mode === "SELECTED" ? value.allowedServerIds : [] });
  }
  function toggle(id: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onChange({ serverAccessMode: "SELECTED", allowedServerIds: [...next] });
  }

  return (
    <fieldset className="space-y-2" data-testid="server-access">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Server access</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Server access">
        {SERVER_ACCESS_MODES.map((m) => (
          <label key={m} className={cn("flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition", value.serverAccessMode === m ? "border-brand bg-brand/10 text-white" : "border-white/10 text-zinc-300 hover:bg-white/5", disabled && "cursor-not-allowed opacity-60")}>
            <input type="radio" name="server-access-mode" className="accent-[var(--brand)]" disabled={disabled} checked={value.serverAccessMode === m} onChange={() => setMode(m)} data-testid={`server-access-${m}`} />
            {SERVER_ACCESS_LABELS[m].label}
          </label>
        ))}
      </div>
      <p className="text-xs text-zinc-500">{SERVER_ACCESS_LABELS[value.serverAccessMode].help} Unassigned servers show as “not found” to this staff member.</p>
      {value.serverAccessMode === "SELECTED" && (
        <div className="space-y-2 rounded-xl border border-white/10 p-3" data-testid="server-access-list">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input className="input pl-9" placeholder="Search by server, owner or port…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search servers" data-testid="server-access-search" />
          </div>
          <div className="text-xs text-zinc-500 tabular-nums">{value.allowedServerIds.length} selected</div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          {!options && !error && <p className="text-xs text-zinc-500">Loading servers…</p>}
          <ul className="max-h-60 divide-y divide-white/5 overflow-y-auto">
            {filtered.map((s) => (
              <li key={s.id}>
                <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                  <input type="checkbox" className="accent-[var(--brand)]" disabled={disabled} checked={selected.has(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} data-testid={`server-access-pick-${s.id}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-zinc-100">{s.name}</span>
                    <span className="block truncate text-xs text-zinc-500">{s.owner}</span>
                  </span>
                  <span className="font-mono text-xs text-zinc-400 tabular-nums">{s.port ?? "—"}</span>
                </label>
              </li>
            ))}
            {options && filtered.length === 0 && <li className="py-4 text-center text-xs text-zinc-500">No servers match.</li>}
          </ul>
        </div>
      )}
    </fieldset>
  );
}

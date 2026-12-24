"use client";

import { useMemo } from "react";
import { PERMISSION_GROUPS, STAFF_PRESETS, type PermissionKey, type StaffPermissionSet, type StaffPresetKey } from "@/lib/rbac-types";
import { permissionsForPreset, togglePermission } from "@/lib/staff-input";
import { Toggle } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

/** Role presets shown as 1-click glass cards (legacy keys stay valid but only show while one is selected). */
const ROLE_CARDS: { key: Exclude<StaffPresetKey, "CUSTOM" | "TICKET_HELPER" | "SERVER_TECHNICIAN" | "NETWORK_MODERATOR">; pill: string }[] = [
  { key: "MAINTENANCE", pill: "maintenance" },
  { key: "SUPPORT", pill: "support" },
  { key: "DEVELOPER", pill: "developer" },
  { key: "ADMIN", pill: "admin" },
];

const LEGACY: StaffPresetKey[] = ["TICKET_HELPER", "SERVER_TECHNICIAN", "NETWORK_MODERATOR"];
const TICKET_TOGGLES: PermissionKey[] = ["canReplyTickets", "canCreateTickets"];

function labelOf(key: PermissionKey): string {
  for (const g of PERMISSION_GROUPS) for (const k of g.keys) if (k.key === key) return k.label;
  return key;
}

/**
 * Preset switcher + the grouped permission list. Picking a preset only changes the form (nothing is saved until
 * Save), the "Preview" strip shows what flips against `baseline`, and editing any flag afterwards marks it Custom.
 */
export function PermissionMatrix({ value, onChange, disabled, baseline, showPresets = true }: { value: StaffPermissionSet; onChange: (next: StaffPermissionSet) => void; disabled?: boolean; baseline?: StaffPermissionSet; showPresets?: boolean }) {
  const changes = useMemo(() => {
    if (!baseline) return null;
    const keys = PERMISSION_GROUPS.flatMap((g) => g.keys.map((k) => k.key));
    return { on: keys.filter((k) => value[k] && !baseline[k]), off: keys.filter((k) => !value[k] && baseline[k]) };
  }, [value, baseline]);
  const presetState =
    value.presetName === "CUSTOM"
      ? "Custom: flags were edited individually."
      : LEGACY.includes(value.presetName)
        ? `Legacy preset: ${STAFF_PRESETS[value.presetName].label}. Pick a role above to move to the new presets.`
        : `${STAFF_PRESETS[value.presetName].label} preset.`;

  return (
    <div className="space-y-5" data-testid="staff-permissions">
      {showPresets && (
        <div className="space-y-2">
          <span className="label">Role preset</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Role preset" data-testid="staff-preset-switcher">
            {ROLE_CARDS.map((c) => {
              const active = value.presetName === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  data-testid={`preset-pick-${c.key}`}
                  onClick={() => onChange(permissionsForPreset(c.key, value))}
                  className={cn("glass-panel min-h-11 rounded-2xl border p-3 text-left transition", active ? "border-border-strong" : "border-transparent hover:bg-bg-elevated", disabled && "cursor-not-allowed opacity-60")}
                >
                  <span className="role-pill" data-role={c.pill}>{STAFF_PRESETS[c.key].label}</span>
                  <span className="mt-1.5 block text-xs text-text-secondary">{STAFF_PRESETS[c.key].description}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-text-secondary" data-testid="staff-preset-state">
            {presetState}
            {" "}The account role always stays STAFF.
          </p>
          {changes && (changes.on.length > 0 || changes.off.length > 0) && (
            <div className="rounded-xl border border-border-subtle bg-bg-inset p-3 text-xs" data-testid="staff-preset-preview" aria-live="polite">
              <div className="mb-1 font-semibold text-text-secondary">Preview (not saved yet)</div>
              {changes.on.length > 0 && <p className="text-text-primary">Turns on: {changes.on.map(labelOf).join(", ")}</p>}
              {changes.off.length > 0 && <p className="text-status-offline">Turns off: {changes.off.map(labelOf).join(", ")}</p>}
            </div>
          )}
        </div>
      )}
      <div className="grid gap-2 rounded-xl border border-border-subtle p-3 sm:grid-cols-2" data-testid="ticket-toggles">
        {TICKET_TOGGLES.map((k) => (
          <div key={k} data-testid={`perm-${k}`} className="[&>label]:min-h-11">
            <Toggle checked={value[k]} disabled={disabled} onChange={(v) => onChange(togglePermission(value, k, v))} label={k === "canReplyTickets" ? "Reply to tickets" : "Create tickets"} />
          </div>
        ))}
      </div>
      {PERMISSION_GROUPS.map((g) => {
        const keys = g.keys.filter((k) => !TICKET_TOGGLES.includes(k.key));
        if (!keys.length) return null;
        return (
          <fieldset key={g.title} className="space-y-1.5">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-secondary">{g.title}</legend>
            {keys.map((k) => (
              <label key={k.key} className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border-subtle bg-bg-inset px-3 py-2.5 transition hover:bg-bg-elevated", disabled && "cursor-not-allowed opacity-60")}>
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
                  data-testid={`perm-${k.key}`}
                  disabled={disabled}
                  checked={value[k.key]}
                  onChange={(e) => onChange(togglePermission(value, k.key, e.target.checked))}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text-primary">{k.label}</span>
                  <span className="block text-xs text-text-secondary">{k.help}</span>
                </span>
              </label>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

"use client";

import { PERMISSION_GROUPS, STAFF_PRESETS, type PermissionKey, type StaffPermissionSet, type StaffPresetKey } from "@/lib/rbac-types";
import { permissionsForPreset, togglePermission } from "@/lib/staff-input";
import { cn } from "@/lib/utils";

const PRESET_LABEL: Record<StaffPresetKey, string> = {
  TICKET_HELPER: STAFF_PRESETS.TICKET_HELPER.label,
  SERVER_TECHNICIAN: STAFF_PRESETS.SERVER_TECHNICIAN.label,
  NETWORK_MODERATOR: STAFF_PRESETS.NETWORK_MODERATOR.label,
  CUSTOM: "Custom",
};

/** Preset selector + the 18 grouped permission checkboxes. Editing a box switches the preset to CUSTOM. */
export function PermissionMatrix({ value, onChange, disabled }: { value: StaffPermissionSet; onChange: (next: StaffPermissionSet) => void; disabled?: boolean }) {
  return (
    <div className="space-y-5" data-testid="staff-permissions">
      <label className="block">
        <span className="label">Permission preset</span>
        <select
          className="input"
          data-testid="staff-preset"
          disabled={disabled}
          value={value.presetName}
          onChange={(e) => onChange(permissionsForPreset(e.target.value as StaffPresetKey, value))}
          aria-label="Permission preset"
        >
          {(Object.keys(PRESET_LABEL) as StaffPresetKey[]).map((k) => (
            <option key={k} value={k}>{PRESET_LABEL[k]}{k !== "CUSTOM" ? "" : " (pick individually)"}</option>
          ))}
        </select>
        {value.presetName !== "CUSTOM" && <span className="mt-1 block text-xs text-zinc-500">{STAFF_PRESETS[value.presetName].description}</span>}
      </label>
      {PERMISSION_GROUPS.map((g) => (
        <fieldset key={g.title} className="space-y-1.5">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{g.title}</legend>
          {g.keys.map((k) => (
            <label key={k.key} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2.5 transition hover:bg-white/5", disabled && "cursor-not-allowed opacity-60")}>
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
                data-testid={`perm-${k.key}`}
                disabled={disabled}
                checked={value[k.key as PermissionKey]}
                onChange={(e) => onChange(togglePermission(value, k.key, e.target.checked))}
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-zinc-100">{k.label}</span>
                <span className="block text-xs text-zinc-500">{k.help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

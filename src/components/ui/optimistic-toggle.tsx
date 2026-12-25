"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Toggle, type ToggleName } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import type { ActionResult } from "@/lib/action";

/** Flips instantly (optimistic UI), shows the toast from the action, and rolls back if it fails. */
export function OptimisticToggle({ checked, action, label, ariaLabel, disabled, refresh = true, onDone }: { checked: boolean; action: (v: boolean) => Promise<ActionResult<unknown>>; disabled?: boolean; refresh?: boolean; onDone?: () => void; label?: ReactNode; ariaLabel?: string } & ToggleName) {
  const { run } = useAction();
  const [value, setValue] = useState(checked);
  useEffect(() => setValue(checked), [checked]);
  return (
    <Toggle
      checked={value}
      disabled={disabled}
      {...({ label, ariaLabel } as ToggleName)}
      onChange={async (v) => {
        setValue(v);
        const r = await run(() => action(v), { refresh });
        if (!r.ok) setValue(!v);
        onDone?.();
      }}
    />
  );
}

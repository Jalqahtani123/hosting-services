"use client";

import { FlaskConical } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAction } from "@/components/ui/use-action";
import { disableDemoMode, enableDemoMode } from "@/actions/admin/ops";
import { SandboxBadge } from "@/components/sandbox-badge";

export type DemoState = { active: boolean; disabledByAdmin: boolean; envWouldEnable: boolean; envFlag: boolean | null };

/** Admin -> Operations: shows whether Demo Mode is on and offers the one-click disable (and re-enable). */
export function DemoModeCard({ state }: { state: DemoState }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  if (!state.active && !state.disabledByAdmin) return null;
  return (
    <section className="card card-pad border-amber-500/20" data-testid="demo-mode-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 font-bold text-white"><FlaskConical className="h-4 w-4 text-amber-300" /> Demo Mode {state.active && <SandboxBadge />}</h2>
          <p className="mt-1 max-w-2xl text-sm text-zinc-400">
            {state.active
              ? "Test payments are active (Stripe sandbox / SkipCash sandbox) and starter plans tagged as demo are listed. No real money is charged. Disabling removes only those demo plans. Accounts, wallet transactions and servers are never touched."
              : "Demo Mode was disabled here. Banners are hidden and the site runs as live production."}
          </p>
        </div>
        {state.active ? (
          <button
            className="btn-primary btn-sm"
            data-testid="demo-disable"
            disabled={pending}
            onClick={async () => {
              if (!(await confirm({ title: "Disable Demo Mode & Clean Up?", body: "Removes the demo plans and hides all demo banners. Real accounts, wallet transactions and servers are not touched.", confirmLabel: "Disable & clean up", danger: false }))) return;
              await run(() => disableDemoMode());
            }}
          >
            Disable Demo Mode &amp; Clean Up
          </button>
        ) : state.envWouldEnable ? (
          <button className="btn-ghost btn-sm" data-testid="demo-enable" disabled={pending} onClick={() => void run(() => enableDemoMode())}>Re-enable Demo Mode</button>
        ) : null}
      </div>
    </section>
  );
}

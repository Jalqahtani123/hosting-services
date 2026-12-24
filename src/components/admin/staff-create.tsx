"use client";

import { useEffect, useState } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy } from "@dnd-kit/sortable";
import { Dices, Plus, UserPlus } from "lucide-react";
import { DragHandle, SortableItem, useDndSensors } from "@/components/dnd";
import { CopyButton, Field, Modal } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { PermissionMatrix } from "@/components/admin/permission-matrix";
import { createStaffAccountAction } from "@/actions/admin/users";
import { NO_PERMISSIONS, STAFF_PRESETS, type StaffPermissionSet, type StaffPresetKey } from "@/lib/rbac-types";
import { passwordFromBytes, permissionsForPreset, sanitizePresetOrder } from "@/lib/staff-input";
import { ServerAccessPicker } from "@/components/admin/server-access-picker";
import type { StaffServerAccess } from "@/lib/staff-server-access";
import { cn } from "@/lib/utils";

const ORDER_KEY = "staffPresetOrder";
const CUSTOM_CARD = { label: "Custom", description: "Start from nothing and tick exactly what this person needs." };

export function CreateStaffButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-primary" data-testid="create-staff" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Create Staff Account
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Create staff account" wide>
        {open && <CreateStaffForm onClose={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

function CreateStaffForm({ onClose }: { onClose: () => void }) {
  const { run, pending } = useAction();
  const [f, setF] = useState({ displayName: "", staffTitle: "", email: "", password: "" });
  const [perms, setPerms] = useState<StaffPermissionSet>({ ...NO_PERMISSIONS });
  const [access, setAccess] = useState<StaffServerAccess>({ serverAccessMode: "NONE", allowedServerIds: [] });
  const [order, setOrder] = useState<StaffPresetKey[]>(sanitizePresetOrder(null));
  const [done, setDone] = useState<{ loginUrl: string; email: string; password: string } | null>(null);
  const sensors = useDndSensors();

  useEffect(() => {
    try {
      setOrder(sanitizePresetOrder(JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null")));
    } catch {
      /* ignore corrupt value */
    }
  }, []);

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(order, order.indexOf(e.active.id as StaffPresetKey), order.indexOf(e.over.id as StaffPresetKey));
    setOrder(next);
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  }

  function generate() {
    setF((p) => ({ ...p, password: passwordFromBytes(crypto.getRandomValues(new Uint8Array(16)), 16) }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => createStaffAccountAction({ ...f, presetName: perms.presetName, permissions: perms, ...access }), { refresh: true });
    if (r.ok && r.data) setDone({ ...r.data, password: f.password });
  }

  if (done) {
    return (
      <div className="space-y-4" data-testid="staff-credentials">
        <p className="text-sm text-text-secondary">Account created. Share these sign-in details securely, the password is not stored anywhere readable and will not be shown again.</p>
        <div className="space-y-2 rounded-2xl border border-border-subtle bg-bg-canvas p-4">
          {([["Login URL", done.loginUrl], ["Email", done.email], ["Password", done.password]] as const).map(([label, value]) => (
            <div key={label} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wide text-text-secondary">{label}</div>
                <div className="break-all font-mono text-sm text-text-primary" data-testid={`cred-${label.toLowerCase().replace(" ", "-")}`}>{value}</div>
              </div>
              <CopyButton value={value} label={`Copy ${label.toLowerCase()}`} />
            </div>
          ))}
        </div>
        <button className="btn-primary w-full" onClick={onClose}>Done</button>
      </div>
    );
  }

  return (
    <form className="space-y-6" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label="Display name"><input className="input" required value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} data-testid="staff-name" /></Field>
        <Field label="Title" hint="Shown next to their name, e.g. Support lead"><input className="input" value={f.staffTitle} onChange={(e) => setF({ ...f, staffTitle: e.target.value })} data-testid="staff-title" /></Field>
        <Field label="Email"><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} data-testid="staff-email" /></Field>
        <Field label="Password" hint="At least 10 characters">
          <div className="flex gap-2">
            <input className="input font-mono" type="text" required minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} data-testid="staff-password" autoComplete="off" />
            <button type="button" className="btn-ghost shrink-0" onClick={generate} data-testid="staff-generate-password"><Dices className="h-4 w-4" /> Generate strong password</button>
          </div>
        </Field>
      </div>

      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">Presets, drag to reorder</div>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="staff-preset-cards">
              {order.map((k) => {
                const info = k === "CUSTOM" ? CUSTOM_CARD : STAFF_PRESETS[k];
                const active = perms.presetName === k;
                return (
                  <SortableItem key={k} id={k}>
                    {(handle) => (
                      <div className={cn("flex items-start gap-2 rounded-2xl border p-3 transition", active ? "border-border-strong bg-bg-elevated" : "border-border-subtle hover:bg-bg-elevated")} data-testid={`preset-card-${k}`}>
                        <DragHandle attributes={handle.attributes} listeners={handle.listeners} />
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPerms(permissionsForPreset(k, perms))}>
                          <span className="block text-sm font-semibold text-text-primary">{info.label}</span>
                          <span className="block text-xs text-text-secondary">{info.description}</span>
                        </button>
                      </div>
                    )}
                  </SortableItem>
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      <PermissionMatrix value={perms} onChange={setPerms} showPresets={false} />
      <ServerAccessPicker value={access} onChange={setAccess} presetLabel={perms.presetName === "CUSTOM" ? "Custom" : STAFF_PRESETS[perms.presetName].label} />

      <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
        <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={pending} data-testid="staff-submit"><UserPlus className="h-4 w-4" /> Create account</button>
      </div>
    </form>
  );
}

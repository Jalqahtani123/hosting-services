"use client";

import { Loader2, Save, Undo2 } from "lucide-react";

/** Floating bar shown while a form has unsaved changes (server.properties, staff permissions, settings…). */
export function StickySaveBar({ dirty, saving, onSave, onDiscard, message = "You have unsaved changes" }: { dirty: boolean; saving?: boolean; onSave: () => void; onDiscard?: () => void; message?: string }) {
  if (!dirty) return null;
  return (
    <div className="toast-in sticky bottom-4 z-30 mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-ember/30 bg-surface2/95 px-4 py-3 shadow-2xl backdrop-blur" role="region" aria-label="Unsaved changes" data-testid="sticky-save-bar">
      <span className="flex items-center gap-2 text-sm text-amber-100">
        <span className="h-2 w-2 animate-pulse motion-reduce:animate-none rounded-full bg-ember" /> {message}
      </span>
      <div className="flex gap-2">
        {onDiscard && (
          <button type="button" className="btn-ghost btn-sm" onClick={onDiscard} disabled={saving}>
            <Undo2 className="h-3.5 w-3.5" /> Discard
          </button>
        )}
        <button type="button" className="btn-primary btn-sm" onClick={onSave} disabled={saving} data-testid="sticky-save">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save changes
        </button>
      </div>
    </div>
  );
}

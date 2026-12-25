"use client";

import { Loader2, Save, Undo2 } from "lucide-react";
import { useT } from "@/components/i18n-provider";

/** Floating bar shown while a form has unsaved changes (server.properties, staff permissions, settings…). */
export function StickySaveBar({ dirty, saving, onSave, onDiscard, message }: { dirty: boolean; saving?: boolean; onSave: () => void; onDiscard?: () => void; message?: string }) {
  const { t } = useT();
  if (!dirty) return null;
  return (
    <div className="toast-in sticky bottom-4 z-30 mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 glass-elevated rounded-xl px-4 py-3" role="region" aria-label={t("ui.unsaved")} data-testid="sticky-save-bar">
      <span className="flex items-center gap-2 text-sm text-status-pending">
        <span className="h-1.5 w-1.5 rounded-full bg-status-pending" /> {message ?? t("ui.unsaved")}
      </span>
      <div className="flex gap-2">
        {onDiscard && (
          <button type="button" className="btn-ghost btn-sm" onClick={onDiscard} disabled={saving}>
            <Undo2 className="h-3.5 w-3.5" /> {t("ui.discard")}
          </button>
        )}
        <button type="button" className="btn-primary btn-sm" onClick={onSave} disabled={saving} data-testid="sticky-save">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} {t("ui.saveChanges")}
        </button>
      </div>
    </div>
  );
}

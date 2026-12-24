"use client";

import { useMemo, useState } from "react";
import { Folder, Home } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/primitives";
import { baseName, folderList, moveNodes, type DemoFs, type MoveSkipReason } from "@/lib/demo-fs";
import { useDemo } from "./demo-context";

/**
 * Destination picker for "Move to...": the folder tree as a radio list (arrow keys move between folders, disabled ones are
 * skipped). A folder where nothing of the selection could move (itself, its own descendants, where the items already are,
 * /plugins when every name is taken or reserved) is disabled with its reason; partial results are reported after the move.
 */
export function MoveDialog({ fs, paths, reserved, onMove, onClose }: { fs: DemoFs; paths: readonly string[]; reserved: ReadonlySet<string>; onMove: (dest: string) => void; onClose: () => void }) {
  const { tr, lang } = useDemo();
  const [dest, setDest] = useState<string | null>(null);
  const rows = useMemo(
    () =>
      folderList(fs).map((f) => {
        const r = moveNodes(fs, paths, f.path, { reserved });
        const reason: MoveSkipReason | null = r.moved.length === 0 ? (r.skipped[0]?.reason ?? "notFound") : null;
        return { ...f, reason };
      }),
    [fs, paths, reserved],
  );
  return (
    <Modal open onClose={onClose} title={tr("demo.fm.move.title", { n: paths.length })} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} closeLabel={tr("demo.fm.close")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dest !== null) onMove(dest);
        }}
        className="space-y-3"
      >
        <div role="radiogroup" aria-label={tr("demo.fm.move.label")} className="max-h-72 overflow-y-auto rounded-xl border border-border-subtle bg-bg-inset p-1" data-testid="demo-move-list">
          {rows.map((f) => {
            const name = f.path === "/" ? tr("demo.fm.root") : baseName(f.path);
            const Icon = f.path === "/" ? Home : Folder;
            return (
              <label
                key={f.path}
                className={cn("flex min-h-11 items-center gap-2 rounded-lg pe-2 text-sm lg:min-h-9", f.reason ? "cursor-not-allowed text-text-secondary" : "cursor-pointer text-text-primary hover:bg-bg-elevated", dest === f.path && "bg-bg-elevated")}
                style={{ paddingInlineStart: `${f.depth * 16 + 8}px` }}
                data-testid={`demo-move-opt-${f.path === "/" ? "/" : f.path.slice(1)}`}
              >
                <input type="radio" name="demo-move-dest" className="h-4 w-4 shrink-0" value={f.path} checked={dest === f.path} disabled={!!f.reason} onChange={() => setDest(f.path)} />
                <Icon className="h-4 w-4 shrink-0 text-accent-primary" aria-hidden />
                <span className="min-w-0 truncate" dir="ltr">{name}</span>
                {f.reason && <span className="min-w-0 text-xs text-text-secondary">({tr(`demo.fm.move.reason.${f.reason}`)})</span>}
              </label>
            );
          })}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost min-h-11 lg:min-h-9" onClick={onClose}>{tr("demo.fm.cancel")}</button>
          <button type="submit" className="btn-primary min-h-11 lg:min-h-9" disabled={dest === null} data-testid="demo-move-ok">{tr("demo.fm.move.ok")}</button>
        </div>
      </form>
    </Modal>
  );
}

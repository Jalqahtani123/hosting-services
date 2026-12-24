"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Lock, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { readFile, writeFile } from "@/actions/server";

const FILE = "/server.properties";

/** The whole server.properties as text. Saving goes through the file action, which puts the locked port and the plan's player cap back. */
export function RawPropertiesTab({ serverId, blocked, refreshKey, onSaved, onDirtyChange }: { serverId: string; blocked: boolean; refreshKey: number; onSaved: () => void; onDirtyChange?: (dirty: boolean) => void }) {
  const { run, pending } = useAction();
  const [text, setText] = useState<string | null>(null);
  const [original, setOriginal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dirty = text !== null && text !== original;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    const r = await readFile(serverId, FILE);
    if (r.ok) {
      setText(r.data ?? "");
      setOriginal(r.data ?? "");
      setError(null);
    } else setError(r.error);
  }, [serverId]);

  // first open, and again after the Settings tab saved (unless there are unsaved edits here)
  useEffect(() => {
    if (!dirty) void load();
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (text === null) return;
    const r = await run(() => writeFile(serverId, FILE, text), { refresh: false });
    if (!r.ok) return;
    await load(); // show what was really written (locked keys restored)
    onSaved();
  }

  return (
    <div className="space-y-3" data-testid="properties-raw">
      <p className="flex items-start gap-2 rounded-xl border border-border-subtle bg-bg-elevated px-3 py-2 text-xs text-text-secondary">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-secondary" />
        <span><b className="text-text-secondary">server-port</b> and <b className="text-text-secondary">max-players</b> are locked: if you change them here they are put back to your assigned port and your plan&apos;s player limit when you save.</span>
      </p>
      {blocked && <p className="rounded-xl bg-status-pending/10 px-3 py-2 text-xs text-status-pending">You have unsaved changes on the Settings tab. Save or discard them first, then edit the raw file.</p>}
      {error && <p className="text-sm text-status-offline">{error}</p>}
      {text === null && !error && <Loader2 className="h-5 w-5 animate-spin text-text-secondary" />}
      {text !== null && (
        <>
          <textarea
            className="input min-h-[22rem] resize-y whitespace-pre font-mono text-xs leading-relaxed"
            value={text}
            onChange={(e) => setText(e.target.value)}
            readOnly={blocked}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            aria-label="server.properties"
            data-testid="properties-raw-text"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-text-secondary">{dirty ? "Unsaved changes" : "Saved"} · takes effect after a restart</span>
            <button className="btn-primary" disabled={!dirty || pending || blocked} onClick={() => void save()}><Save className="h-4 w-4" /> Save file</button>
          </div>
        </>
      )}
    </div>
  );
}

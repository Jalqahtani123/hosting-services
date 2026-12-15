"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal } from "./primitives";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  /** Destructive styling (red button). Default true. */
  danger?: boolean;
  /** When set, the user must type this exact text (e.g. the server name or PURGE) to enable the button. */
  typed?: string;
};

type Ask = (opts: ConfirmOptions) => Promise<boolean>;
const ConfirmCtx = createContext<Ask>(async () => false);

/**
 * Safe destructive-action confirmation. `const confirm = useConfirm(); if (await confirm({...})) …`
 * Replaces window.confirm(): keyboard accessible, Escape cancels, optional typed confirmation.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [text, setText] = useState("");
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback<Ask>((o) => {
    resolver.current?.(false);
    setText("");
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);
  const close = useCallback((v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  }, []);
  const danger = opts?.danger !== false;
  const ready = !opts?.typed || text.trim() === opts.typed;
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Modal open={!!opts} onClose={() => close(false)} title={opts?.title ?? ""}>
        {opts && (
          <form
            className="space-y-4"
            data-testid="confirm-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) close(true);
            }}
          >
            <div className="flex gap-3 text-sm text-zinc-300">
              {danger && <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-300" />}
              <div className="min-w-0 space-y-2">{opts.body ?? "Are you sure?"}</div>
            </div>
            {opts.typed && (
              <label className="block">
                <span className="label">
                  Type <span className="font-mono normal-case text-white">{opts.typed}</span> to confirm
                </span>
                <input className="input font-mono" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" aria-label="Confirmation text" data-testid="confirm-input" />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => close(false)}>
                Cancel
              </button>
              <button type="submit" className={cn(danger ? "btn-danger" : "btn-primary")} disabled={!ready} data-testid="confirm-ok">
                {opts.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </ConfirmCtx.Provider>
  );
}

export function useConfirm(): Ask {
  return useContext(ConfirmCtx);
}

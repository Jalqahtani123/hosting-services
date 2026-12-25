"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal } from "./primitives";
import { cn } from "@/lib/utils";
import { translate, type Lang } from "@/lib/i18n-dict";
import { resolveUiLang } from "@/lib/page-lang";

export type ConfirmOptions = {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  /** Destructive styling (red button). Default true. */
  danger?: boolean;
  /** When set, the user must type this exact text (e.g. the server name or PURGE) to enable the button. */
  typed?: string;
};

export type PromptOptions = {
  title: string;
  body?: ReactNode;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  maxLength?: number;
  /** Allow submitting an empty value (resolves ""). Default false. */
  optional?: boolean;
};

type Ask = (opts: ConfirmOptions) => Promise<boolean>;
type AskText = (opts: PromptOptions) => Promise<string | null>;
const ConfirmCtx = createContext<Ask>(async () => false);
const PromptCtx = createContext<AskText>(async () => null);

/**
 * Safe destructive-action confirmation. `const confirm = useConfirm(); if (await confirm({...})) …`
 * Replaces window.confirm(): keyboard accessible, Escape cancels, optional typed confirmation.
 */
/** `lang` pins the dialog language (English-only islands); without it the language follows the page the dialog opens over. */
export function ConfirmProvider({ children, lang: forced }: { children: ReactNode; lang?: Lang }) {
  const [uiLang, setUiLang] = useState<Lang>("en");
  const t = (key: string) => translate(uiLang, key);
  const dlg = { dir: uiLang === "ar" ? ("rtl" as const) : ("ltr" as const), lang: uiLang, closeLabel: t("ui.close") };
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [text, setText] = useState("");
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback<Ask>((o) => {
    resolver.current?.(false);
    setText("");
    setUiLang(resolveUiLang(forced));
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, [forced]);
  const close = useCallback((v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  }, []);
  const [prompt, setPrompt] = useState<PromptOptions | null>(null);
  const [value, setValue] = useState("");
  const promptResolver = useRef<((v: string | null) => void) | null>(null);
  const askText = useCallback<AskText>((o) => {
    promptResolver.current?.(null);
    setValue(o.defaultValue ?? "");
    setUiLang(resolveUiLang(forced));
    setPrompt(o);
    return new Promise<string | null>((resolve) => {
      promptResolver.current = resolve;
    });
  }, [forced]);
  const closePrompt = useCallback((v: string | null) => {
    promptResolver.current?.(v);
    promptResolver.current = null;
    setPrompt(null);
  }, []);
  const danger = opts?.danger !== false;
  const ready = !opts?.typed || text.trim() === opts.typed;
  return (
    <ConfirmCtx.Provider value={ask}>
      <PromptCtx.Provider value={askText}>
      {children}
      <Modal open={!!prompt} onClose={() => closePrompt(null)} title={prompt?.title ?? ""} {...dlg}>
        {prompt && (
          <form
            className="space-y-4"
            data-testid="prompt-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              const v = value.trim();
              if (v || prompt.optional) closePrompt(v);
            }}
          >
            {prompt.body && <div className="min-w-0 space-y-2 text-sm text-text-secondary">{prompt.body}</div>}
            <label className="block">
              {prompt.label && <span className="label">{prompt.label}</span>}
              <input
                className="input"
                autoFocus
                value={value}
                maxLength={prompt.maxLength ?? 120}
                placeholder={prompt.placeholder}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="off"
                aria-label={prompt.label ?? prompt.title}
                data-testid="prompt-input"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => closePrompt(null)}>
                {t("ui.cancel")}
              </button>
              <button type="submit" className="btn-primary" disabled={!prompt.optional && !value.trim()} data-testid="prompt-ok">
                {prompt.confirmLabel ?? t("ui.save")}
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={!!opts} onClose={() => close(false)} title={opts?.title ?? ""} {...dlg}>
        {opts && (
          <form
            className="space-y-4"
            data-testid="confirm-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) close(true);
            }}
          >
            <div className="flex gap-3 text-sm text-text-secondary">
              {danger && <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-status-offline" />}
              <div className="min-w-0 space-y-2">{opts.body ?? t("ui.areYouSure")}</div>
            </div>
            {opts.typed && (
              <label className="block">
                <span className="label">
                  {t("ui.typePre")} <bdi dir="ltr" className="font-mono normal-case text-text-primary">{opts.typed}</bdi> {t("ui.typePost")}
                </span>
                <input className="input font-mono" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" aria-label={t("ui.confirmText")} data-testid="confirm-input" />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => close(false)}>
                {t("ui.cancel")}
              </button>
              <button type="submit" className={cn(danger ? "btn-danger" : "btn-primary")} disabled={!ready} data-testid="confirm-ok">
                {opts.confirmLabel ?? t("ui.confirm")}
              </button>
            </div>
          </form>
        )}
      </Modal>
      </PromptCtx.Provider>
    </ConfirmCtx.Provider>
  );
}

export function useConfirm(): Ask {
  return useContext(ConfirmCtx);
}

/** Polished replacement for window.prompt(): `const prompt = usePrompt(); const name = await prompt({ title, label })` → string, or null when cancelled. */
export function usePrompt(): AskText {
  return useContext(PromptCtx);
}

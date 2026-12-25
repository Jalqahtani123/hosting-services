"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/components/i18n-provider";
import { ToastProvider } from "@/components/ui/toast";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";

/**
 * Areas that are not translated yet. They read as proper English (left-to-right, `lang="en"`, English dialogs and toasts
 * inside) instead of mixing English words into a right-to-left Arabic page.
 */
export function EnglishOnly({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <I18nProvider lang="en">
      {/* own toast and confirm providers: the nearest provider wins, so dialogs and toasts fired in here are English too */}
      <ToastProvider lang="en">
        <ConfirmProvider lang="en">
          <div dir="ltr" lang="en" data-lang="en" data-english-only="" className={className}>
            {children}
          </div>
        </ConfirmProvider>
      </ToastProvider>
    </I18nProvider>
  );
}

/** Server-panel tools that still render in English only. Keep in step with <EnglishOnly> in server-panel.tsx (a test checks both ways). Every tool is translated now. */
export const ENGLISH_ONLY_PANEL_TOOLS: readonly string[] = [];

/** Customer components inside translated screens that are wrapped in <EnglishOnly> at their call site (none right now). */
export const ENGLISH_ONLY_SECTIONS: readonly { file: string; what: string }[] = [];

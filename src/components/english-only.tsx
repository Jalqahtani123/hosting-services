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

/** Server-panel tools that still render in English only. Keep in step with <EnglishOnly> in server-panel.tsx (a test checks both ways). */
export const ENGLISH_ONLY_PANEL_TOOLS = ["versions", "proxy", "world", "motd", "players", "icon", "resourcepack", "bedrock", "mctools", "java", "schedules", "profiler", "activity", "users"] as const;

/** Customer components inside translated screens that are wrapped in <EnglishOnly> at their call site. */
export const ENGLISH_ONLY_SECTIONS = [
  { file: "src/components/panel/server-panel.tsx", what: "the tool bodies listed in ENGLISH_ONLY_PANEL_TOOLS, plus the Files upload extras" },
  { file: "src/components/server/billing-panel.tsx", what: "Domain card, upgrade wizard, public listing, danger zone and staff clone card" },
  { file: "src/components/server/properties-editor.tsx", what: "Raw file tab" },
] as const;

"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Rocket, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";

const KEY = "driftpvp.gettingStarted.dismissed";

const STEPS = [1, 2, 3, 4];
const WORDS = ["console", "motd", "plugins", "tps", "vcpu", "backup", "force", "port", "owner", "nvme", "pack"];

/** A collapsible guide strip: four steps plus a plain-English glossary. Open for accounts without a server, collapsed otherwise. Dismissible, remembered per browser. */
export function GettingStarted({ hasServers = false }: { hasServers?: boolean }) {
  const { t } = useT();
  const [hidden, setHidden] = useState(true);
  const [open, setOpen] = useState(!hasServers);
  useEffect(() => setHidden(localStorage.getItem(KEY) === "1"), []);
  if (hidden) return null;
  return (
    <section className="card" data-testid="getting-started" aria-label={t("dash.gs.aria")}>
      <div className="flex items-center gap-2 px-3 py-1.5 sm:px-4">
        <button
          type="button"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1 text-start sm:min-h-10"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Rocket className="h-4 w-4 shrink-0 text-text-muted" />
          <span className="min-w-0 text-sm font-semibold leading-snug text-text-primary">{t("dash.gs.title")}</span>
          <ChevronDown className={cn("ms-auto h-4 w-4 shrink-0 text-text-muted transition", open && "rotate-180")} />
        </button>
        <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-bg-elevated hover:text-text-primary sm:h-9 sm:w-9" aria-label={t("dash.gs.hide")} onClick={() => { localStorage.setItem(KEY, "1"); setHidden(true); }} data-testid="getting-started-dismiss"><X className="h-4 w-4" /></button>
      </div>
      {open && (
        <div className="space-y-4 border-t border-border-subtle p-4">
          <ol className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((n) => (
              <li key={n} className="flex gap-3">
                <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-elevated text-xs text-text-secondary">{n}</span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-text-primary">{t(`dash.gs.step${n}.t`)}</div>
                  <p className="text-sm text-text-secondary">{t(`dash.gs.step${n}.b`)}</p>
                </div>
              </li>
            ))}
          </ol>
          <details className="text-sm text-text-secondary">
            <summary className="cursor-pointer font-semibold text-text-primary">{t("dash.gs.words")}</summary>
            <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {WORDS.map((w) => (
                <div key={w}><dt className="inline font-semibold text-text-primary">{t(`dash.gs.w.${w}.t`)}: </dt><dd className="inline text-text-secondary">{t(`dash.gs.w.${w}.d`)}</dd></div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Rocket, X } from "lucide-react";
import { cn } from "@/lib/utils";

const KEY = "driftpvp.gettingStarted.dismissed";

const STEPS = [
  { n: 1, title: "Pick a plan", body: "Press Deploy Server and choose a ready-made plan or build your own. Your server is ready in about a minute." },
  { n: 2, title: "Press Start", body: "Open your server and press the green Start button. The Console shows what it is doing." },
  { n: 3, title: "Share the address", body: "Copy the address from the top of the page and send it to friends. Press How to join for step-by-step help." },
  { n: 4, title: "Make it yours", body: "Add plugins or mods, set the welcome message (MOTD), or give players a resource pack." },
];

const WORDS: [string, string][] = [
  ["Console", "A text window where your server talks. You can type commands into it."],
  ["MOTD", "The two-line message players see under your server name in their list."],
  ["Plugins / Mods", "Add-ons that change how the game works, like ranks, homes or new items."],
  ["TPS", "The game's speed. 20 is perfect, below 15 players feel lag."],
  ["vCPU", "A slice of the processor. More vCPU helps busy servers."],
  ["Backup", "A saved copy of your server you can go back to."],
  ["Force stop", "Switches the server off at once without saving. Use it only if Stop does not work."],
  ["Port", "The number after your address. Each server has its own, so players reach yours and not someone else's."],
  ["Owner / Active", "Owner means the server is yours. Active means it is paid and running normally."],
  ["NVMe disk", "Fast storage for your worlds, plugins and backups."],
  ["Resource pack", "A download that changes how the game looks and sounds for your players."],
];

/** A collapsible guide strip: four steps plus a plain-English glossary. Open for accounts without a server, collapsed otherwise. Dismissible, remembered per browser. */
export function GettingStarted({ hasServers = false }: { hasServers?: boolean }) {
  const [hidden, setHidden] = useState(true);
  const [open, setOpen] = useState(!hasServers);
  useEffect(() => setHidden(localStorage.getItem(KEY) === "1"), []);
  if (hidden) return null;
  return (
    <section className="card" data-testid="getting-started" aria-label="Getting started">
      <div className="flex items-center gap-2 px-3 py-1.5 sm:px-4">
        <button
          type="button"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1 text-start sm:min-h-10"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Rocket className="h-4 w-4 shrink-0 text-text-muted" />
          <span className="min-w-0 text-sm font-semibold leading-snug text-text-primary">New here? Four steps to your first server</span>
          <ChevronDown className={cn("ms-auto h-4 w-4 shrink-0 text-text-muted transition", open && "rotate-180")} />
        </button>
        <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-bg-elevated hover:text-text-primary sm:h-9 sm:w-9" aria-label="Hide the getting started guide" onClick={() => { localStorage.setItem(KEY, "1"); setHidden(true); }} data-testid="getting-started-dismiss"><X className="h-4 w-4" /></button>
      </div>
      {open && (
        <div className="space-y-4 border-t border-border-subtle p-4">
          <ol className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n} className="flex gap-3">
                <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-elevated text-xs text-text-secondary">{s.n}</span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-text-primary">{s.title}</div>
                  <p className="text-sm text-text-secondary">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <details className="text-sm text-text-secondary">
            <summary className="cursor-pointer font-semibold text-text-primary">What do these words mean?</summary>
            <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {WORDS.map(([w, d]) => (
                <div key={w}><dt className="inline font-semibold text-text-primary">{w}: </dt><dd className="inline text-text-secondary">{d}</dd></div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </section>
  );
}

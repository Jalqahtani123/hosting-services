"use client";

import { useEffect, useState } from "react";
import { Rocket, X } from "lucide-react";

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

/** A short welcome for new customers: four steps plus a plain-English glossary. Dismissible, remembered per browser. */
export function GettingStarted() {
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(localStorage.getItem(KEY) === "1"), []);
  if (hidden) return null;
  return (
    <section className="card card-pad space-y-4 border-brand/30" data-testid="getting-started" aria-label="Getting started">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-white"><Rocket className="h-5 w-5 text-brand" /> New here? Four steps to your first server</h2>
          <p className="text-sm text-zinc-400">No experience needed. Hover or tap any word you don&apos;t know in the glossary below.</p>
        </div>
        <button className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white" aria-label="Hide the getting started guide" onClick={() => { localStorage.setItem(KEY, "1"); setHidden(true); }} data-testid="getting-started-dismiss"><X className="h-4 w-4" /></button>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s) => (
          <li key={s.n} className="rounded-xl bg-white/5 p-3">
            <div className="mb-1 flex items-center gap-2 font-semibold text-white"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand/20 text-xs text-brand">{s.n}</span>{s.title}</div>
            <p className="text-sm text-zinc-400">{s.body}</p>
          </li>
        ))}
      </ol>
      <details className="text-sm text-zinc-300">
        <summary className="cursor-pointer font-semibold text-white">What do these words mean?</summary>
        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {WORDS.map(([w, d]) => (
            <div key={w}><dt className="inline font-semibold text-white">{w}: </dt><dd className="inline text-zinc-400">{d}</dd></div>
          ))}
        </dl>
      </details>
    </section>
  );
}

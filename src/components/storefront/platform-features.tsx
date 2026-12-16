"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Archive, FolderOpen, Globe, Puzzle, SlidersHorizontal, SquareTerminal, Stethoscope, Users, Wrench } from "lucide-react";
import { PLATFORM_FEATURES, type PlatformFeature } from "@/lib/platform-features";
import { diagnoseLog } from "@/lib/log-diagnosis";
import { COLOR_CODES, parseMotd } from "@/lib/motd";
import { MAX_COORD, MAX_NETHER_INPUT, formatCoord, netherToOverworld, overworldToNether, parseCoord } from "@/lib/coords";
import { cn } from "@/lib/utils";

const CHIP_ICONS: Partial<Record<PlatformFeature["icon"], typeof Puzzle>> = {
  folder: FolderOpen,
  globe: Globe,
  backup: Archive,
  users: Users,
};
/** features that get a live preview tile above; the rest sit in the quiet strip below */
const TILE_IDS = ["addons", "console", "properties"];

function Tile({ id, icon: Icon, title, text, className, children }: { id: string; icon: typeof Puzzle; title: string; text: string; className?: string; children: ReactNode }) {
  return (
    <article className={cn("card flex min-w-0 flex-col p-5", className)} data-testid={`feature-${id}`}>
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-ice"><Icon className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0">
          <h3 className="font-semibold leading-tight text-white">{title}</h3>
          <p className="mt-1 text-sm leading-snug text-zinc-400">{text}</p>
        </div>
      </header>
      <div className="mt-auto min-w-0">{children}</div>
    </article>
  );
}

const PLUGINS = [
  { file: "LuckPerms-5.4", blurb: "Permissions" },
  { file: "WorldEdit-7.3", blurb: "Building tools" },
  { file: "EssentialsX-2.20", blurb: "Core commands" },
  { file: "Geyser-Spigot", blurb: "Bedrock crossplay" },
];

function PluginToggles() {
  const [on, setOn] = useState<Record<string, boolean>>({ "LuckPerms-5.4": true, "WorldEdit-7.3": true, "EssentialsX-2.20": true, "Geyser-Spigot": false });
  const enabled = PLUGINS.filter((p) => on[p.file]).length;
  return (
    <div>
      <ul className="divide-y divide-white/5 rounded-xl border border-line bg-canvas/60">
        {PLUGINS.map((p) => (
          <li key={p.file} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5">
            <div className="min-w-0">
              <div className={cn("num truncate text-[13px]", on[p.file] ? "text-zinc-100" : "text-zinc-500 line-through decoration-zinc-600")} dir="ltr">
                {p.file}.jar{on[p.file] ? "" : <span className="text-ember no-underline">.disabled</span>}
              </div>
              <div className="text-[11px] text-zinc-500">{p.blurb}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={on[p.file]}
              aria-label={`${p.file} ${on[p.file] ? "enabled" : "disabled"}`}
              onClick={() => setOn((s) => ({ ...s, [p.file]: !s[p.file] }))}
              className="-me-1 flex h-11 w-12 shrink-0 items-center justify-center"
            >
              <span className={cn("relative h-6 w-11 rounded-full transition", on[p.file] ? "bg-ice" : "bg-white/15")}>
                <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on[p.file] ? "start-[22px]" : "start-0.5")} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="num mt-2 text-xs text-zinc-500">{enabled} of {PLUGINS.length} enabled. Changes apply on restart.</p>
    </div>
  );
}

const SAMPLES: { label: string; line: string }[] = [
  { label: "Out of memory", line: "[Server thread/ERROR]: java.lang.OutOfMemoryError: Java heap space" },
  { label: "Port busy", line: "[Server thread/ERROR]: FAILED TO BIND TO PORT! java.net.BindException: Address already in use" },
  { label: "EULA", line: "[Server thread/INFO]: You need to agree to the EULA in order to run the server." },
];

function CrashDoctor() {
  const [i, setI] = useState(0);
  const finding = useMemo(() => diagnoseLog([SAMPLES[i].line])[0], [i]);
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Sample log" className="snap-tabs">
        {SAMPLES.map((s, n) => (
          <button key={s.label} type="button" role="tab" aria-selected={i === n} onClick={() => setI(n)} className="tab-pill min-h-11 sm:min-h-10">{s.label}</button>
        ))}
      </div>
      <pre className="num overflow-x-auto rounded-xl border border-line bg-canvas/60 p-3 text-xs leading-relaxed text-zinc-400" dir="ltr"><code>{SAMPLES[i].line}</code></pre>
      {finding && (
        <div className="card-2 p-3.5" data-testid="doctor-result">
          <div className="eyebrow !text-ember">Diagnosis</div>
          <div className="mt-1 font-semibold text-white">{finding.title}</div>
          <p className="mt-1 line-clamp-3 text-sm leading-snug text-zinc-400">{finding.detail}</p>
          {finding.fix && <span className="mt-2.5 inline-flex min-h-8 items-center rounded-lg bg-white/[0.07] px-3 text-xs font-semibold text-zinc-200">{finding.fix.label}</span>}
        </div>
      )}
    </div>
  );
}

function MotdStudio() {
  const [text, setText] = useState("&6&lDriftPVP &8» &aBoxPvP &7Season 4");
  const segs = useMemo(() => parseMotd(text), [text]);
  return (
    <div className="grid gap-4 md:grid-cols-2 md:items-end">
      <div className="min-w-0">
        <label className="label" htmlFor="motd-demo">motd=</label>
        <input id="motd-demo" className="input num" dir="ltr" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Colour codes">
          {COLOR_CODES.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => setText((t) => `${t}&${c.code}`)}
              aria-label={`${c.name} (&${c.code})`}
              title={`&${c.code} ${c.name}`}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-[11px] font-bold sm:h-7 sm:w-7"
              style={{ background: `${c.hex}22`, color: c.hex === "#000000" ? "#888" : c.hex }}
            >
              {c.code}
            </button>
          ))}
        </div>
      </div>
      <div className="min-w-0 rounded-xl border border-line bg-[#1c1c1c] p-3" aria-live="polite">
        <div className="flex items-center gap-3">
          <span className="h-12 w-12 shrink-0 rounded bg-[repeating-conic-gradient(#3b3b3b_0%_25%,#2a2a2a_0%_50%)] bg-[length:12px_12px]" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 text-[13px] text-white"><span className="truncate">My Server</span><span className="num text-xs text-zinc-400">12/40</span></div>
            <div className="num break-words text-[13px] leading-snug" dir="ltr">
              {segs.length === 0 ? <span className="text-zinc-600">Type a MOTD</span> : segs.map((s, n) => (
                <span key={n} style={{ color: s.color, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? "italic" : "normal", textDecoration: [s.underline && "underline", s.strike && "line-through"].filter(Boolean).join(" ") || undefined }}>{s.text}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function NetherCalc() {
  const [toNether, setToNether] = useState(true);
  const [x, setX] = useState("1280");
  const [z, setZ] = useState("-640");
  const max = toNether ? MAX_COORD : MAX_NETHER_INPUT;
  const px = parseCoord(x, max);
  const pz = parseCoord(z, max);
  const out = px !== null && pz !== null ? (toNether ? overworldToNether(px, pz) : netherToOverworld(px, pz)) : null;
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-lg bg-white/[0.04] p-1 text-xs font-semibold">
        {[true, false].map((v) => (
          <button key={String(v)} type="button" role="tab" aria-selected={toNether === v} onClick={() => setToNether(v)} className={cn("min-h-10 rounded-md px-2 transition", toNether === v ? "bg-white/[0.1] text-white" : "text-zinc-400 hover:text-white")}>
            {v ? "Overworld → Nether" : "Nether → Overworld"}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {([["X", x, setX], ["Z", z, setZ]] as const).map(([k, v, set]) => (
          <label key={k} className="block">
            <span className="label">{k}</span>
            <input className="input num" inputMode="numeric" dir="ltr" value={v} onChange={(e) => set(e.target.value)} aria-invalid={parseCoord(v, max) === null} />
          </label>
        ))}
      </div>
      <div className="card-2 flex items-center justify-between gap-3 px-3.5 py-3" data-testid="nether-result">
        <span className="eyebrow">{toNether ? "Nether" : "Overworld"}</span>
        <span className="num text-lg font-semibold text-ice" dir="ltr">{out ? formatCoord(out) : "enter numbers"}</span>
      </div>
    </div>
  );
}

/** Interactive bento: four small live-looking previews of panel tools (fake static data, nothing is sent anywhere) plus a quiet strip for the rest. */
export function PlatformFeatures({ title = "Everything you need to manage your server", subtitle = "Every tool is built into the panel, so running a Minecraft server stays simple." }: { title?: string; subtitle?: string }) {
  const byId = (id: string) => PLATFORM_FEATURES.find((f) => f.id === id);
  const strip = PLATFORM_FEATURES.filter((f) => !TILE_IDS.includes(f.id));
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" data-testid="platform-features">
      <div className="mb-8 max-w-2xl">
        <div className="eyebrow mb-2">Control panel</div>
        <h2 className="display text-2xl sm:text-4xl">{title}</h2>
        <p className="mt-2 text-sm text-zinc-400 sm:text-base">{subtitle}</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-6">
        <Tile id="addons" icon={Puzzle} title={byId("addons")?.title ?? "Plugins & mods"} text="Install from Modrinth, then switch any jar on or off." className="lg:col-span-3">
          <PluginToggles />
        </Tile>
        <Tile id="console" icon={Stethoscope} title="Crash & log doctor" text={byId("console")?.description ?? "Plain-English diagnosis of your console."} className="lg:col-span-3">
          <CrashDoctor />
        </Tile>
        <Tile id="properties" icon={SlidersHorizontal} title="MOTD studio" text="Edit server.properties visually and preview colours before you save." className="lg:col-span-4">
          <MotdStudio />
        </Tile>
        <Tile id="tools" icon={Wrench} title="Minecraft tools" text="Portal maths built in." className="lg:col-span-2">
          <NetherCalc />
        </Tile>
      </div>
      <ul className="mt-4 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {strip.map((f) => {
          const Icon = CHIP_ICONS[f.icon] ?? SquareTerminal;
          return (
            <li key={f.id} className="flex min-w-0 items-start gap-3 bg-surface p-4" data-testid={`feature-${f.id}`}>
              <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-zinc-400" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                <p className="mt-0.5 text-xs leading-snug text-zinc-500">{f.description}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

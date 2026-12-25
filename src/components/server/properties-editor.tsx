"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Loader2, Lock, Palette, Save, Swords, Plane, Box, ShieldCheck, Skull, Gamepad2, Eye } from "lucide-react";
import { Slider, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { HelpTip } from "@/components/ui/help-tip";
import { StickySaveBar } from "@/components/ui/sticky-save-bar";
import { readServerProperties, saveServerProperties } from "@/actions/server";
import { EDITABLE_PROPERTIES, PROPERTY_HELP } from "@/lib/properties";
import { groupProperties, type PropertyCategory } from "@/lib/property-categories";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "./types";
import { RawPropertiesTab } from "./properties-raw";

/** A card with one real control: the ON/OFF switch. A click anywhere else on the card forwards to it, and the help tip stays a separate sibling button (no nested interactive elements). */
function ToggleCard({ id, icon, title, text, on, warnWhenOff, onChange, tip }: { id: string; icon: React.ReactNode; title: string; text: string; on: boolean; warnWhenOff?: boolean; onChange: (v: boolean) => void; tip?: React.ReactNode }) {
  return (
    <div onClick={() => onChange(!on)} className={cn("cursor-pointer rounded-2xl border p-4 transition", on ? "border-accent-primary/50 bg-bg-elevated" : warnWhenOff ? "border-status-pending/50 bg-status-pending/10" : "border-border-subtle bg-bg-elevated hover:border-border-strong")}>
      <div className="flex items-start justify-between gap-2">
        <span className={cn("rounded-xl p-2", on ? "bg-bg-elevated text-accent-primary" : warnWhenOff ? "bg-status-pending/20 text-status-pending" : "bg-bg-elevated text-text-secondary")}>{icon}</span>
        <button type="button" data-testid={`prop-card-${id}`} role="switch" aria-checked={on} aria-label={title} className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide", on ? "bg-bg-elevated text-text-primary" : "bg-bg-elevated text-text-secondary")}>{on ? "ON" : "OFF"}</button>
      </div>
      <div className="mt-3 flex items-center gap-1 font-semibold text-text-primary">{title}{tip && <span className="relative" onClick={(e) => e.stopPropagation()}>{tip}</span>}</div>
      <p className="mt-0.5 text-xs text-text-secondary">{text}</p>
    </div>
  );
}

function ChoiceCard({ id, icon, title, options, value, onChange }: { id: string; icon: React.ReactNode; title: string; options: readonly string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="rounded-2xl border border-border-subtle bg-bg-elevated p-4">
      <div className="mb-3 flex items-center gap-2 font-semibold text-text-primary"><span className="rounded-xl bg-bg-elevated p-2 text-text-secondary">{icon}</span>{title}</div>
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} data-testid={`prop-choice-${id}-${o}`} onClick={() => onChange(o)} className={cn("rounded-lg border px-2 py-1.5 text-xs capitalize transition", value === o ? "border-accent-primary/50 bg-bg-elevated font-semibold text-text-primary" : "border-border-subtle text-text-secondary hover:text-text-primary")}>{o}</button>
        ))}
      </div>
      <p className="mt-2 text-xs text-text-secondary">{PROPERTY_HELP[id]}</p>
    </div>
  );
}

function Section({ id, label, changed, open, onToggle, children }: { id: string; label: string; changed: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-border-subtle" data-testid={`prop-section-${id}`}>
      <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-start" aria-expanded={open} aria-controls={`prop-section-body-${id}`} onClick={onToggle}>
        <span className="font-semibold text-text-primary">{label}</span>
        <span className="flex items-center gap-2">
          {changed > 0 && <span className="badge bg-bg-elevated text-accent-primary">{changed} changed</span>}
          <ChevronDown className={cn("h-4 w-4 text-text-secondary transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && <div id={`prop-section-body-${id}`} className="space-y-5 border-t border-border-subtle p-4">{children}</div>}
    </section>
  );
}

type View = "settings" | "raw";
const VIEWS: { id: View; label: string }[] = [{ id: "settings", label: "Settings" }, { id: "raw", label: "Raw file" }];
const GROUPS = groupProperties(EDITABLE_PROPERTIES.map((f) => f.key));

export function PropertiesEditor({ server, onOpenMotd, canRaw = false }: { server: CtrlServer; onOpenMotd?: () => void; canRaw?: boolean }) {
  const { run, pending } = useAction();
  const toast = useToast();
  const [props, setProps] = useState<Record<string, string> | null>(null);
  const [original, setOriginal] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("settings");
  const [rawOpened, setRawOpened] = useState(false);
  const [rawKey, setRawKey] = useState(0);
  const [rawDirty, setRawDirty] = useState(false);
  const [closed, setClosed] = useState<Set<PropertyCategory>>(new Set());

  const reload = useCallback(async () => {
    const r = await readServerProperties(server.id);
    if (r.ok) {
      setProps(r.data ?? {});
      setOriginal(r.data ?? {});
      setError(null);
    } else setError(r.error);
  }, [server.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const set = (k: string, v: string) => setProps((p) => ({ ...(p ?? {}), [k]: v }));
  const changed = props ? Object.keys(props).filter((k) => props[k] !== original[k]) : [];
  const save = async () => {
    if (!props) return;
    // Saving here while the Raw tab has unsaved text would later be overwritten by that stale text.
    if (rawDirty) return toast("error", "You have unsaved edits in the Raw file tab. Save them there first.");
    const res = await run(() => saveServerProperties(server.id, Object.fromEntries(changed.map((k) => [k, props[k]]))), { refresh: false });
    if (res.ok) {
      setOriginal(props);
      setRawKey((n) => n + 1);
    }
  };
  const flag = (k: string, dflt = false) => (props?.[k] === undefined || props[k] === "" ? dflt : props[k] === "true");
  const difficulties = (EDITABLE_PROPERTIES.find((f) => f.key === "difficulty") as { options: readonly string[] }).options;
  const gamemodes = (EDITABLE_PROPERTIES.find((f) => f.key === "gamemode") as { options: readonly string[] }).options;
  const viewDistance = Number(props?.["view-distance"]) || 10;

  /** The tactile cards (switches, choices and the view-distance slider). */
  const cards: Record<string, () => ReactNode> = {
    pvp: () => <ToggleCard key="pvp" id="pvp" icon={<Swords className="h-5 w-5" />} title="PvP" text="Players can damage each other." on={flag("pvp", true)} onChange={(b) => set("pvp", String(b))} />,
    "allow-flight": () => <ToggleCard key="allow-flight" id="allow-flight" icon={<Plane className="h-5 w-5" />} title="Allow flight" text="Stops players being kicked for flying, needed by fly plugins and mods." on={flag("allow-flight")} onChange={(b) => set("allow-flight", String(b))} />,
    "enable-command-block": () => <ToggleCard key="enable-command-block" id="enable-command-block" icon={<Box className="h-5 w-5" />} title="Command blocks" text="Lets map makers use command blocks." on={flag("enable-command-block")} onChange={(b) => set("enable-command-block", String(b))} />,
    "online-mode": () => (
      <ToggleCard
        key="online-mode"
        id="online-mode"
        icon={flag("online-mode", true) ? <ShieldCheck className="h-5 w-5" /> : <Skull className="h-5 w-5" />}
        title="Online mode (cracked off)"
        text={flag("online-mode", true) ? "Only real Minecraft accounts can join (safe)." : "Cracked accounts can join, anyone can use any name!"}
        on={flag("online-mode", true)}
        warnWhenOff
        onChange={(b) => set("online-mode", String(b))}
        tip={<HelpTip label="What is online mode?">Online mode checks every player against Minecraft&apos;s account servers. Leave it ON so nobody can pretend to be someone else. Turn it OFF only for cracked / offline servers, and then add an auth plugin and a whitelist, otherwise anyone can join as an admin&apos;s name.</HelpTip>}
      />
    ),
    difficulty: () => <ChoiceCard key="difficulty" id="difficulty" icon={<Skull className="h-5 w-5" />} title="Difficulty" options={difficulties} value={props?.difficulty || "easy"} onChange={(v) => set("difficulty", v)} />,
    gamemode: () => <ChoiceCard key="gamemode" id="gamemode" icon={<Gamepad2 className="h-5 w-5" />} title="Gamemode" options={gamemodes} value={props?.gamemode || "survival"} onChange={(v) => set("gamemode", v)} />,
    "view-distance": () => (
      <div key="view-distance" className="rounded-2xl border border-border-subtle bg-bg-elevated p-4 sm:col-span-2 xl:col-span-3">
        <div className="mb-2 flex items-center gap-2 font-semibold text-text-primary">
          <span className="rounded-xl bg-bg-elevated p-2 text-text-secondary"><Eye className="h-5 w-5" /></span> View distance
          <HelpTip label="What is view distance?">How many chunks (16×16 blocks) around each player the server sends. Higher looks nicer but uses much more CPU and RAM, 8–10 is a good balance, drop to 6 if players feel lag.</HelpTip>
        </div>
        <Slider label="Chunks" min={2} max={32} value={viewDistance} onChange={(n) => set("view-distance", String(n))} />
        <p className="mt-1 text-xs text-text-secondary">{PROPERTY_HELP["view-distance"]}</p>
      </div>
    ),
  };

  const field = (key: string): ReactNode => {
    const f = EDITABLE_PROPERTIES.find((x) => x.key === key);
    if (!f || !props) return null;
    const v = props[f.key] ?? "";
    if (f.type === "toggle")
      return (
        <div key={f.key} className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle px-3 py-2.5">
          <span>
            <span className="block text-sm text-text-primary">{f.label}</span>
            <span className="block text-xs text-text-secondary">{PROPERTY_HELP[f.key]}</span>
          </span>
          <Toggle checked={v === "true"} ariaLabel={f.label} onChange={(b) => set(f.key, String(b))} />
        </div>
      );
    if (f.type === "select")
      return (
        <label key={f.key} className="block">
          <span className="label">{f.label}</span>
          <select className="input" value={v} onChange={(e) => set(f.key, e.target.value)}>
            {f.options.map((o) => <option key={o}>{o}</option>)}
          </select>
          <span className="mt-1 block text-xs text-text-secondary">{PROPERTY_HELP[f.key]}</span>
        </label>
      );
    if (f.type === "range")
      return (
        <div key={f.key}>
          <Slider label={f.label} min={f.min} max={f.key === "max-players" && server.maxPlayers ? Math.min(f.max, server.maxPlayers) : f.max} value={Math.min(Number(v) || f.min, f.key === "max-players" && server.maxPlayers ? server.maxPlayers : Infinity)} onChange={(n) => set(f.key, String(n))} />
          {f.key === "max-players" && (
            <span className="mt-1 flex items-center gap-1 text-xs text-text-secondary" data-testid="max-players-cap">
              <Lock className="h-3 w-3 shrink-0" />
              {server.maxPlayers ? `Locked to your plan: it allows up to ${server.maxPlayers} players.` : "Locked to your plan's player limit."}
            </span>
          )}
          <span className="block text-xs text-text-secondary">{PROPERTY_HELP[f.key]}</span>
        </div>
      );
    if (f.key === "motd")
      return (
        <div key={f.key} className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle px-3 py-2.5 md:col-span-2" data-testid="motd-link">
          <span>
            <span className="block text-sm text-text-primary">{f.label}</span>
            <span className="block text-xs text-text-secondary">{PROPERTY_HELP[f.key]}</span>
          </span>
          <button type="button" className="btn-ghost btn-sm shrink-0" onClick={onOpenMotd}><Palette className="h-3.5 w-3.5" /> Open MOTD Studio</button>
        </div>
      );
    return (
      <label key={f.key} className="block">
        <span className="label">{f.label}</span>
        <input className="input font-mono" value={v} onChange={(e) => set(f.key, e.target.value)} />
        <span className="mt-1 block text-xs text-text-secondary">{PROPERTY_HELP[f.key]}</span>
      </label>
    );
  };

  return (
    <div>
      <div className="card card-pad">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-text-primary">server.properties</h3>
          {view === "settings" && rawDirty && <span className="w-full rounded-lg bg-status-pending/10 px-3 py-1.5 text-xs text-status-pending">Unsaved edits in the Raw file tab. Save them there before saving here.</span>}
          {view === "settings" && (
            <button className="btn-primary btn-sm" disabled={!props || pending || changed.length === 0} onClick={save}>
              <Save className="h-3.5 w-3.5" /> Save {changed.length ? `(${changed.length})` : ""}
            </button>
          )}
        </div>
        {canRaw && (
          <div className="mb-4 inline-flex max-w-full rounded-xl border border-border-subtle bg-bg-elevated p-1" role="tablist" aria-label="Properties view">
            {VIEWS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={view === t.id}
                data-testid={`properties-tab-${t.id}`}
                onClick={() => {
                  setView(t.id);
                  if (t.id === "raw") setRawOpened(true);
                }}
                className={cn("min-h-11 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition sm:min-h-9", view === t.id ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:bg-bg-elevated")}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        {view === "settings" && (
          <>
            {error && <p className="text-sm text-status-offline">{error}</p>}
            {!props && !error && <Loader2 className="h-5 w-5 animate-spin text-text-secondary" />}
            {props && (
              <div className="space-y-3">
                {GROUPS.map((g) => {
                  const cardKeys = g.keys.filter((k) => cards[k]);
                  const fieldKeys = g.keys.filter((k) => !cards[k]);
                  return (
                    <Section
                      key={g.id}
                      id={g.id}
                      label={g.label}
                      changed={g.keys.filter((k) => changed.includes(k)).length}
                      open={!closed.has(g.id)}
                      onToggle={() => setClosed((c) => { const n = new Set(c); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                    >
                      {cardKeys.length > 0 && <div data-testid={`property-cards-${g.id}`} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{cardKeys.map((k) => cards[k]())}</div>}
                      {(fieldKeys.length > 0 || g.id === "network") && (
                        <div className="grid gap-5 md:grid-cols-2">
                          {fieldKeys.map(field)}
                          {g.id === "network" && (
                            <div className="flex items-start gap-3 rounded-xl border border-border-subtle bg-bg-elevated px-3 py-2.5" data-testid="prop-locked-server-port">
                              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
                              <span>
                                <span className="block text-sm text-text-primary">Server port</span>
                                <span className="block text-xs text-text-secondary">Locked. Your port is assigned to you automatically and is always put back if it is edited.</span>
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </Section>
                  );
                })}
              </div>
            )}
            {props?.["online-mode"] === "false" && (
              <p className="mt-4 rounded-xl bg-status-pending/10 px-3 py-2 text-xs text-status-pending">Cracked mode is on: anyone can join with any username. Use an auth plugin and a whitelist.</p>
            )}
            <p className="mt-4 text-xs text-text-secondary">Changes are written to server.properties and take effect after a restart.</p>
          </>
        )}
        {canRaw && rawOpened && (
          <div hidden={view !== "raw"}>
            <RawPropertiesTab serverId={server.id} blocked={changed.length > 0} refreshKey={rawKey} onSaved={() => void reload()} onDirtyChange={setRawDirty} />
          </div>
        )}
      </div>
      <StickySaveBar dirty={view === "settings" && changed.length > 0} saving={pending} onSave={save} onDiscard={() => setProps(original)} message={`${changed.length} unsaved ${changed.length === 1 ? "change" : "changes"} in server.properties`} />
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Loader2, Palette, Save, Swords, Plane, Box, ShieldCheck, Skull, Gamepad2, Eye } from "lucide-react";
import { Slider, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { HelpTip } from "@/components/ui/help-tip";
import { StickySaveBar } from "@/components/ui/sticky-save-bar";
import { readServerProperties, saveServerProperties } from "@/actions/server";
import { EDITABLE_PROPERTIES, PROPERTY_HELP } from "@/lib/properties";
import { cn } from "@/lib/utils";

/** Keys shown as tactile cards at the top; the generic grid below skips them. */
const CARD_KEYS = new Set(["pvp", "allow-flight", "enable-command-block", "online-mode", "difficulty", "gamemode", "view-distance"]);

function ToggleCard({ id, icon, title, text, on, warnWhenOff, onChange, tip }: { id: string; icon: React.ReactNode; title: string; text: string; on: boolean; warnWhenOff?: boolean; onChange: (v: boolean) => void; tip?: React.ReactNode }) {
  return (
    <div className={cn("relative rounded-2xl border p-4 transition", on ? "border-brand/50 bg-brand/10" : warnWhenOff ? "border-amber-400/50 bg-amber-400/10" : "border-white/10 bg-white/[0.03] hover:border-white/20")}>
      <button type="button" data-testid={`prop-card-${id}`} role="switch" aria-checked={on} aria-label={title} onClick={() => onChange(!on)} className="absolute inset-0 rounded-2xl" />
      <div className="pointer-events-none flex items-start justify-between gap-2">
        <span className={cn("rounded-xl p-2", on ? "bg-brand/20 text-brand" : warnWhenOff ? "bg-amber-400/20 text-amber-300" : "bg-white/5 text-zinc-400")}>{icon}</span>
        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide", on ? "bg-white/15 text-white" : "bg-white/5 text-zinc-500")}>{on ? "ON" : "OFF"}</span>
      </div>
      <div className="pointer-events-none mt-3 flex items-center gap-1 font-semibold text-white">{title}{tip && <span className="pointer-events-auto relative z-10">{tip}</span>}</div>
      <p className="pointer-events-none mt-0.5 text-xs text-zinc-400">{text}</p>
    </div>
  );
}

function ChoiceCard({ id, icon, title, options, value, onChange }: { id: string; icon: React.ReactNode; title: string; options: readonly string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-3 flex items-center gap-2 font-semibold text-white"><span className="rounded-xl bg-white/5 p-2 text-zinc-300">{icon}</span>{title}</div>
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} data-testid={`prop-choice-${id}-${o}`} onClick={() => onChange(o)} className={cn("rounded-lg border px-2 py-1.5 text-xs capitalize transition", value === o ? "border-brand bg-brand/15 font-semibold text-white" : "border-white/10 text-zinc-400 hover:text-white")}>{o}</button>
        ))}
      </div>
      <p className="mt-2 text-xs text-zinc-500">{PROPERTY_HELP[id]}</p>
    </div>
  );
}
import type { CtrlServer } from "./types";

export function PropertiesEditor({ server, onOpenMotd }: { server: CtrlServer; onOpenMotd?: () => void }) {
  const { run, pending } = useAction();
  const [props, setProps] = useState<Record<string, string> | null>(null);
  const [original, setOriginal] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void readServerProperties(server.id).then((r) => {
      if (r.ok) {
        setProps(r.data ?? {});
        setOriginal(r.data ?? {});
      } else setError(r.error);
    });
  }, [server.id]);

  const set = (k: string, v: string) => setProps((p) => ({ ...(p ?? {}), [k]: v }));
  const changed = props ? Object.keys(props).filter((k) => props[k] !== original[k]) : [];
  const save = async () => {
    if (!props) return;
    const res = await run(() => saveServerProperties(server.id, Object.fromEntries(changed.map((k) => [k, props[k]]))), { refresh: false });
    if (res.ok) setOriginal(props);
  };
  const flag = (k: string, dflt = false) => (props?.[k] === undefined || props[k] === "" ? dflt : props[k] === "true");
  const difficulties = (EDITABLE_PROPERTIES.find((f) => f.key === "difficulty") as { options: readonly string[] }).options;
  const gamemodes = (EDITABLE_PROPERTIES.find((f) => f.key === "gamemode") as { options: readonly string[] }).options;
  const viewDistance = Number(props?.["view-distance"]) || 10;

  return (
    <div>
      <div className="card card-pad">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">server.properties</h3>
          <button
            className="btn-primary btn-sm"
            disabled={!props || pending || changed.length === 0}
            onClick={save}
          >
            <Save className="h-3.5 w-3.5" /> Save {changed.length ? `(${changed.length})` : ""}
          </button>
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!props && !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />}
        {props && (
          <div data-testid="property-cards" className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <ToggleCard id="pvp" icon={<Swords className="h-5 w-5" />} title="PvP" text="Players can damage each other." on={flag("pvp", true)} onChange={(b) => set("pvp", String(b))} />
            <ToggleCard id="allow-flight" icon={<Plane className="h-5 w-5" />} title="Allow flight" text="Stops players being kicked for flying, needed by fly plugins and mods." on={flag("allow-flight")} onChange={(b) => set("allow-flight", String(b))} />
            <ToggleCard id="enable-command-block" icon={<Box className="h-5 w-5" />} title="Command blocks" text="Lets map makers use command blocks." on={flag("enable-command-block")} onChange={(b) => set("enable-command-block", String(b))} />
            <ToggleCard
              id="online-mode"
              icon={flag("online-mode", true) ? <ShieldCheck className="h-5 w-5" /> : <Skull className="h-5 w-5" />}
              title="Online mode (cracked off)"
              text={flag("online-mode", true) ? "Only real Minecraft accounts can join (safe)." : "Cracked accounts can join, anyone can use any name!"}
              on={flag("online-mode", true)}
              warnWhenOff
              onChange={(b) => set("online-mode", String(b))}
              tip={<HelpTip label="What is online mode?">Online mode checks every player against Minecraft&apos;s account servers. Leave it ON so nobody can pretend to be someone else. Turn it OFF only for cracked / offline servers, and then add an auth plugin and a whitelist, otherwise anyone can join as an admin&apos;s name.</HelpTip>}
            />
            <ChoiceCard id="difficulty" icon={<Skull className="h-5 w-5" />} title="Difficulty" options={difficulties} value={props.difficulty || "easy"} onChange={(v) => set("difficulty", v)} />
            <ChoiceCard id="gamemode" icon={<Gamepad2 className="h-5 w-5" />} title="Gamemode" options={gamemodes} value={props.gamemode || "survival"} onChange={(v) => set("gamemode", v)} />
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:col-span-2 xl:col-span-3">
              <div className="mb-2 flex items-center gap-2 font-semibold text-white">
                <span className="rounded-xl bg-white/5 p-2 text-zinc-300"><Eye className="h-5 w-5" /></span> View distance
                <HelpTip label="What is view distance?">How many chunks (16×16 blocks) around each player the server sends. Higher looks nicer but uses much more CPU and RAM, 8–10 is a good balance, drop to 6 if players feel lag.</HelpTip>
              </div>
              <Slider label="Chunks" min={2} max={32} value={viewDistance} onChange={(n) => set("view-distance", String(n))} />
              <p className="mt-1 text-xs text-zinc-500">{PROPERTY_HELP["view-distance"]}</p>
            </div>
          </div>
        )}
        {props && (
          <div className="grid gap-5 md:grid-cols-2">
            {EDITABLE_PROPERTIES.filter((f) => !CARD_KEYS.has(f.key)).map((f) => {
              const v = props[f.key] ?? "";
              if (f.type === "toggle")
                return (
                  <div key={f.key} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2.5">
                    <span>
                      <span className="block text-sm text-zinc-200">{f.label}</span>
                      <span className="block text-xs text-zinc-500">{PROPERTY_HELP[f.key]}</span>
                    </span>
                    <Toggle checked={v === "true"} onChange={(b) => set(f.key, String(b))} />
                  </div>
                );
              if (f.type === "select")
                return (
                  <label key={f.key} className="block">
                    <span className="label">{f.label}</span>
                    <select className="input" value={v} onChange={(e) => set(f.key, e.target.value)}>
                      {f.options.map((o) => <option key={o}>{o}</option>)}
                    </select>
                    <span className="mt-1 block text-xs text-zinc-500">{PROPERTY_HELP[f.key]}</span>
                  </label>
                );
              if (f.type === "range")
                return (
                  <div key={f.key}>
                    <Slider label={f.label} min={f.min} max={f.key === "max-players" && server.maxPlayers ? Math.min(f.max, server.maxPlayers) : f.max} value={Math.min(Number(v) || f.min, f.key === "max-players" && server.maxPlayers ? server.maxPlayers : Infinity)} onChange={(n) => set(f.key, String(n))} />
                    {f.key === "max-players" && server.maxPlayers && <span className="block text-xs text-zinc-500" data-testid="max-players-cap">Your plan allows up to {server.maxPlayers} players.</span>}
                    <span className="block text-xs text-zinc-500">{PROPERTY_HELP[f.key]}</span>
                  </div>
                );
              if (f.key === "motd")
                return (
                  <div key={f.key} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2.5 md:col-span-2" data-testid="motd-link">
                    <span>
                      <span className="block text-sm text-zinc-200">{f.label}</span>
                      <span className="block text-xs text-zinc-500">{PROPERTY_HELP[f.key]}</span>
                    </span>
                    <button type="button" className="btn-ghost btn-sm shrink-0" onClick={onOpenMotd}><Palette className="h-3.5 w-3.5" /> Open MOTD Studio</button>
                  </div>
                );
              return (
                <label key={f.key} className="block">
                  <span className="label">{f.label}</span>
                  <input className="input font-mono" value={v} onChange={(e) => set(f.key, e.target.value)} />
                  <span className="mt-1 block text-xs text-zinc-500">{PROPERTY_HELP[f.key]}</span>
                </label>
              );
            })}
          </div>
        )}
        {props?.["online-mode"] === "false" && (
          <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-300">Cracked mode is on: anyone can join with any username. Use an auth plugin and a whitelist.</p>
        )}
        <p className="mt-4 text-xs text-zinc-500">Changes are written to server.properties and take effect after a restart.</p>
      </div>
      <StickySaveBar dirty={changed.length > 0} saving={pending} onSave={save} onDiscard={() => setProps(original)} message={`${changed.length} unsaved ${changed.length === 1 ? "change" : "changes"} in server.properties`} />
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Loader2, Save, Zap } from "lucide-react";
import { Slider, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { readServerProperties, saveServerProperties, saveStartup } from "@/actions/server";
import { EDITABLE_PROPERTIES } from "@/lib/properties";
import { JVM_PRESETS, jvmFlags, startupCommand } from "@/lib/jvm";
import { BEDROCK_SOFTWARE, JAVA_SOFTWARE, SOFTWARE_INFO, versionsFor } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "./types";
import type { Software } from "@prisma/client";

export function PropertiesEditor({ server }: { server: CtrlServer }) {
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

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
      <div className="card card-pad">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">server.properties</h3>
          <button
            className="btn-primary btn-sm"
            disabled={!props || pending || changed.length === 0}
            onClick={async () => {
              if (!props) return;
              const res = await run(() => saveServerProperties(server.id, Object.fromEntries(changed.map((k) => [k, props[k]]))), { refresh: false });
              if (res.ok) setOriginal(props);
            }}
          >
            <Save className="h-3.5 w-3.5" /> Save {changed.length ? `(${changed.length})` : ""}
          </button>
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!props && !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />}
        {props && (
          <div className="grid gap-5 md:grid-cols-2">
            {EDITABLE_PROPERTIES.map((f) => {
              const v = props[f.key] ?? "";
              if (f.type === "toggle")
                return (
                  <div key={f.key} className="flex items-center justify-between rounded-xl border border-white/10 px-3 py-2.5">
                    <span className="text-sm text-zinc-200">{f.label}</span>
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
                  </label>
                );
              if (f.type === "range")
                return <Slider key={f.key} label={f.label} min={f.min} max={f.max} value={Number(v) || f.min} onChange={(n) => set(f.key, String(n))} />;
              return (
                <label key={f.key} className={cn("block", f.key === "motd" && "md:col-span-2")}>
                  <span className="label">{f.label}</span>
                  <input className="input font-mono" value={v} onChange={(e) => set(f.key, e.target.value)} />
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
      <StartupEditor server={server} />
    </div>
  );
}

function StartupEditor({ server }: { server: CtrlServer }) {
  const { run, pending } = useAction();
  const [preset, setPreset] = useState(server.jvmPreset);
  const [custom, setCustom] = useState(server.customJvmArgs ?? "");
  const [software, setSoftware] = useState(server.software as Software);
  const [version, setVersion] = useState(server.version);
  const list = server.edition === "JAVA" ? JAVA_SOFTWARE : BEDROCK_SOFTWARE;
  const flags = jvmFlags(preset, custom);
  return (
    <div className="card card-pad space-y-4">
      <h3 className="flex items-center gap-2 text-lg font-bold text-white"><Zap className="h-4 w-4 text-brand" /> Startup & JVM</h3>
      {!server.isExternal && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="label">Software</span>
            <select className="input" value={software} onChange={(e) => { const sw = e.target.value as Software; setSoftware(sw); if (!versionsFor(sw).includes(version)) setVersion(versionsFor(sw)[0]); }}>
              {list.map((s) => <option key={s} value={s}>{SOFTWARE_INFO[s].label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label">Version</span>
            <select className="input" value={version} onChange={(e) => setVersion(e.target.value)}>
              {versionsFor(software).map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="space-y-2">
        <span className="label">JVM flags</span>
        {JVM_PRESETS.map((p) => (
          <label key={p.value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3", preset === p.value ? "border-brand bg-brand/10" : "border-white/10")}>
            <input type="radio" name="jvm" checked={preset === p.value} onChange={() => setPreset(p.value)} className="mt-1 accent-[var(--brand)]" />
            <span>
              <span className="block text-sm font-semibold text-white">{p.label}</span>
              <span className="text-xs text-zinc-400">{p.description}</span>
            </span>
          </label>
        ))}
      </div>
      <label className="block">
        <span className="label">Extra JVM arguments</span>
        <input className="input font-mono text-xs" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="-Dfile.encoding=UTF-8" />
      </label>
      <div>
        <span className="label">Startup preview ({flags.length} flags)</span>
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-xl bg-black/60 p-3 font-mono text-[10px] text-zinc-400 scrollbar-thin">{startupCommand(server.ramGb, preset, custom)}</pre>
      </div>
      <button className="btn-primary w-full" disabled={pending} onClick={() => run(() => saveStartup(server.id, { jvmPreset: preset, customJvmArgs: custom, software, version }))}>
        <Save className="h-4 w-4" /> Save startup
      </button>
      <p className="text-xs text-zinc-500">Changing software or version re-creates the server runtime on the next start. Your files are kept — take a backup first.</p>
    </div>
  );
}

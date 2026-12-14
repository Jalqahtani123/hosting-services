"use client";

import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Slider, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { readServerProperties, saveServerProperties } from "@/actions/server";
import { EDITABLE_PROPERTIES, PROPERTY_HELP } from "@/lib/properties";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "./types";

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
    <div>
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
                    <Slider label={f.label} min={f.min} max={f.max} value={Number(v) || f.min} onChange={(n) => set(f.key, String(n))} />
                    <span className="block text-xs text-zinc-500">{PROPERTY_HELP[f.key]}</span>
                  </div>
                );
              return (
                <label key={f.key} className={cn("block", f.key === "motd" && "md:col-span-2")}>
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
    </div>
  );
}

"use client";

import { useState } from "react";
import { CheckCircle2, Coffee, AlertTriangle, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { setJavaVersion } from "@/actions/tools";
import { saveStartup } from "@/actions/server";
import { JAVA_INFO, JAVA_VERSIONS, javaCompatibility, recommendedJava } from "@/lib/java";
import { JVM_PRESETS } from "@/lib/jvm";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "../server/types";
import { HelpTip } from "@/components/ui/help-tip";
import { PanelCard, ToolHeader } from "./tool-header";

export function JavaRuntimeTool({ server, canEdit }: { server: CtrlServer; canEdit: boolean }) {
  const { run, pending } = useAction();
  const auto = recommendedJava(server.version, server.software);
  const [preset, setPreset] = useState(server.jvmPreset);
  const [custom, setCustom] = useState(server.customJvmArgs ?? "");
  const current = server.javaVersion ?? auto;
  const compat = javaCompatibility(current, server.version, server.software);
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Coffee className="h-5 w-5" />} title="Java Runtime">
        Minecraft runs on Java. Each Minecraft version needs a matching Java version — if you&apos;re not sure, keep <b>Automatic</b> and we&apos;ll pick the right
        one for {server.version}.
      </ToolHeader>
      <PanelCard className="space-y-3">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
          Choose a Java version
          <HelpTip label="Which Java version should I pick?">Newer Minecraft versions need newer Java (1.21 needs Java 21, 1.18–1.20 need Java 17, older ones run on Java 8 or 11). A wrong choice can stop the server from starting — if in doubt leave it on Automatic.</HelpTip>
        </div>
        <button
          disabled={!canEdit || pending}
          onClick={() => run(() => setJavaVersion(server.id, null))}
          className={cn("flex w-full items-start gap-3 rounded-xl border p-3 text-left", server.javaVersion === null ? "border-indigo-400 bg-indigo-500/15" : "border-white/10 hover:bg-white/5")}
        >
          <span className="mt-0.5 font-mono text-sm font-bold text-indigo-300">AUTO</span>
          <span>
            <span className="block font-semibold text-white">Automatic (recommended) — Java {auto}</span>
            <span className="text-xs text-slate-400">Always uses the right Java for your Minecraft version.</span>
          </span>
        </button>
        <div className="grid gap-2 md:grid-cols-2">
          {JAVA_VERSIONS.map((v) => (
            <button
              key={v}
              disabled={!canEdit || pending}
              onClick={() => run(() => setJavaVersion(server.id, v))}
              className={cn("rounded-xl border p-3 text-left", server.javaVersion === v ? "border-indigo-400 bg-indigo-500/15" : "border-white/10 hover:bg-white/5")}
            >
              <span className="block font-semibold text-white">
                Java {v} {v === auto && <span className="badge ml-1 bg-emerald-500/15 text-emerald-300">best match</span>}
              </span>
              <span className="text-xs text-slate-400">{JAVA_INFO[v]}</span>
            </button>
          ))}
        </div>
        <p className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", compat.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300")}>
          {compat.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />} {compat.message}
        </p>
        {server.provisioner !== "DOCKER" && server.provisioner !== "MOCK" && (
          <p className="text-xs text-slate-500">Java switching applies to servers hosted on this machine. Remote panel servers use their egg&apos;s Java image.</p>
        )}
      </PanelCard>
      <PanelCard className="space-y-3">
        <h3 className="font-semibold text-white">Performance flags (advanced)</h3>
        <p className="text-sm text-slate-400">Extra Java settings that reduce lag spikes. The default (Aikar&apos;s flags) is right for almost everyone.</p>
        {JVM_PRESETS.map((p) => (
          <label key={p.value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3", preset === p.value ? "border-indigo-400 bg-indigo-500/10" : "border-white/10")}>
            <input type="radio" name="jvm" checked={preset === p.value} onChange={() => setPreset(p.value)} className="mt-1 accent-indigo-400" />
            <span>
              <span className="block text-sm font-semibold text-white">{p.label}</span>
              <span className="text-xs text-slate-400">{p.description}</span>
            </span>
          </label>
        ))}
        <label className="block">
          <span className="label">Extra arguments (optional)</span>
          <input className="input font-mono text-xs" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="-Dfile.encoding=UTF-8" />
        </label>
        <button
          className="btn-primary"
          disabled={!canEdit || pending}
          onClick={() => run(() => saveStartup(server.id, { jvmPreset: preset, customJvmArgs: custom, software: server.software, version: server.version }))}
        >
          <Save className="h-4 w-4" /> Save flags
        </button>
      </PanelCard>
    </div>
  );
}

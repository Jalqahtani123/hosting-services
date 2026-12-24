"use client";

import { useState } from "react";
import { CheckCircle2, Coffee, AlertTriangle, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { setJavaVersion } from "@/actions/tools";
import { saveStartup } from "@/actions/server";
import { JAVA_INFO, JAVA_VERSIONS, imageJava, javaCompatibility, proxyMinJava, recommendedJava } from "@/lib/java";
import { isProxy } from "@/lib/minecraft";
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
  const proxy = isProxy(server.software);
  const proxyMin = proxy ? proxyMinJava(server.software, server.version) : null;
  // a proxy whose stored Java is below what its version needs runs on the raised tag (see imageFor), so show that
  const raised = proxy && server.javaVersion !== null && proxyMin !== null && server.javaVersion < proxyMin;
  const current = raised ? imageJava(proxyMin) : (server.javaVersion ?? auto);
  // new proxies store an explicit Java; the one equal to the automatic choice counts as Automatic
  const isAuto = server.javaVersion === null || (proxy && server.javaVersion === auto);
  const compat = javaCompatibility(current, server.version, server.software);
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Coffee className="h-5 w-5" />} title="Java Runtime">
        Minecraft runs on Java. Each Minecraft version needs a matching Java version, if you&apos;re not sure, keep <b>Automatic</b> and we&apos;ll pick the right
        one for {server.version}.
      </ToolHeader>
      <PanelCard className="space-y-3">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
          Choose a Java version
          <HelpTip label="Which Java version should I pick?">Newer Minecraft versions need newer Java (1.21 needs Java 21, 1.18–1.20 need Java 17, older ones run on Java 8 or 11). A wrong choice can stop the server from starting, if in doubt leave it on Automatic.</HelpTip>
        </div>
        <button
          disabled={!canEdit || pending}
          onClick={() => run(() => setJavaVersion(server.id, null))}
          className={cn("flex w-full items-start gap-3 rounded-xl border p-3 text-start", isAuto ? "border-accent-primary/50 bg-bg-elevated" : "border-border-subtle hover:bg-bg-elevated")}
        >
          <span className="mt-0.5 font-mono text-sm font-semibold text-accent-primary">AUTO</span>
          <span>
            <span className="block font-semibold text-text-primary">Automatic (recommended). Java {auto}</span>
            <span className="text-xs text-text-secondary">Always uses the right Java for your Minecraft version.</span>
          </span>
        </button>
        <div className="grid gap-2 md:grid-cols-2">
          {JAVA_VERSIONS.map((v) => (
            <button
              key={v}
              disabled={!canEdit || pending}
              onClick={() => run(() => setJavaVersion(server.id, v))}
              className={cn("rounded-xl border p-3 text-start", server.javaVersion === v && !isAuto ? "border-accent-primary/50 bg-bg-elevated" : "border-border-subtle hover:bg-bg-elevated")}
            >
              <span className="block font-semibold text-text-primary">
                Java {v} {v === auto && <span className="badge ms-1 bg-accent-muted text-accent-primary">best match</span>}
              </span>
              <span className="text-xs text-text-secondary">{JAVA_INFO[v]}</span>
            </button>
          ))}
        </div>
        {raised && (
          <p className="rounded-xl bg-bg-elevated px-3 py-2 text-sm text-text-secondary" data-testid="proxy-java-raised">
            Your Velocity version needs Java {imageJava(proxyMin)}; it is raised automatically (Java {current} will be used).
          </p>
        )}
        <p className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", compat.ok ? "bg-accent-muted text-accent-primary" : "bg-status-pending/10 text-status-pending")}>
          {compat.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />} {compat.message}
        </p>
        {server.provisioner !== "DOCKER" && server.provisioner !== "MOCK" && (
          <p className="text-xs text-text-secondary">Java switching applies to servers hosted on this machine. Remote panel servers use their egg&apos;s Java image.</p>
        )}
      </PanelCard>
      <PanelCard className="space-y-3">
        <h3 className="font-semibold text-text-primary">Performance flags (advanced)</h3>
        <p className="text-sm text-text-secondary">Extra Java settings that reduce lag spikes. The default (Aikar&apos;s flags) is right for almost everyone.</p>
        {JVM_PRESETS.map((p) => (
          <label key={p.value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3", preset === p.value ? "border-accent-primary/50 bg-bg-elevated" : "border-border-subtle")}>
            <input type="radio" name="jvm" checked={preset === p.value} onChange={() => setPreset(p.value)} className="mt-1 accent-accent-primary" />
            <span>
              <span className="block text-sm font-semibold text-text-primary">{p.label}</span>
              <span className="text-xs text-text-secondary">{p.description}</span>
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

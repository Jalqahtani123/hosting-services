"use client";

import { useState } from "react";
import { CheckCircle2, Coffee, AlertTriangle, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { setJavaVersion } from "@/actions/tools";
import { saveStartup } from "@/actions/server";
import { JAVA_VERSIONS, imageJava, javaCompatibility, proxyMinJava, recommendedJava } from "@/lib/java";
import { isProxy } from "@/lib/minecraft";
import { JVM_PRESETS } from "@/lib/jvm";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import type { CtrlServer } from "../server/types";
import { HelpTip } from "@/components/ui/help-tip";
import { PanelCard, ToolHeader } from "./tool-header";

export function JavaRuntimeTool({ server, canEdit }: { server: CtrlServer; canEdit: boolean }) {
  const { t, rich } = useT();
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
      <ToolHeader icon={<Coffee className="h-5 w-5" />} title={t("panel.tool.java")}>
        {rich("panel.tools.java.sub", { version: server.version })}
      </ToolHeader>
      <PanelCard className="space-y-3">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
          {t("panel.tools.java.choose")}
          <HelpTip label={t("panel.tools.java.helpLabel")}>{t("panel.tools.java.help")}</HelpTip>
        </div>
        <button
          disabled={!canEdit || pending}
          onClick={() => run(() => setJavaVersion(server.id, null))}
          className={cn("flex w-full items-start gap-3 rounded-xl border p-3 text-start", isAuto ? "border-accent-primary/50 bg-bg-elevated" : "border-border-subtle hover:bg-bg-elevated")}
        >
          <span className="mt-0.5 font-mono text-sm font-semibold text-accent-fg">{t("panel.tools.java.auto")}</span>
          <span>
            <span className="block font-semibold text-text-primary"><bdi>{t("panel.tools.java.autoTitle", { v: auto })}</bdi></span>
            <span className="text-xs text-text-secondary">{t("panel.tools.java.autoBody")}</span>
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
                Java {v} {v === auto && <span className="badge ms-1 bg-accent-muted text-accent-fg">{t("panel.tools.java.best")}</span>}
              </span>
              <span className="text-xs text-text-secondary">{t(`panel.tools.java.info.${v}`)}</span>
            </button>
          ))}
        </div>
        {raised && (
          <p className="rounded-xl bg-bg-elevated px-3 py-2 text-sm text-text-secondary" data-testid="proxy-java-raised">
            {t("panel.tools.java.raised", { need: imageJava(proxyMin), current })}
          </p>
        )}
        <p className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", compat.ok ? "bg-accent-muted text-accent-fg" : "bg-status-pending/10 text-status-pending")}>
          {compat.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />} {t(`panel.tools.java.chk.${compat.code}`, compat.vars)}
        </p>
        {server.provisioner !== "DOCKER" && server.provisioner !== "MOCK" && (
          <p className="text-xs text-text-secondary">{t("panel.tools.java.remote")}</p>
        )}
      </PanelCard>
      <PanelCard className="space-y-3">
        <h3 className="font-semibold text-text-primary">{t("panel.tools.java.flagsTitle")}</h3>
        <p className="text-sm text-text-secondary">{t("panel.tools.java.flagsBody")}</p>
        {JVM_PRESETS.map((p) => (
          <label key={p.value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3", preset === p.value ? "border-accent-primary/50 bg-bg-elevated" : "border-border-subtle")}>
            <input type="radio" name="jvm" checked={preset === p.value} onChange={() => setPreset(p.value)} className="mt-1 accent-accent-primary" />
            <span>
              <span className="block text-sm font-semibold text-text-primary">{t(`panel.tools.java.preset.${p.value}`)}</span>
              <span className="text-xs text-text-secondary">{t(`panel.tools.java.preset.${p.value}.d`)}</span>
            </span>
          </label>
        ))}
        <label className="block">
          <span className="label">{t("panel.tools.java.extra")}</span>
          <input dir="ltr" className="input font-mono text-xs" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="-Dfile.encoding=UTF-8" />
        </label>
        <button
          className="btn-primary"
          disabled={!canEdit || pending}
          onClick={() => run(() => saveStartup(server.id, { jvmPreset: preset, customJvmArgs: custom, software: server.software, version: server.version }))}
        >
          <Save className="h-4 w-4" /> {t("panel.tools.java.saveFlags")}
        </button>
      </PanelCard>
    </div>
  );
}

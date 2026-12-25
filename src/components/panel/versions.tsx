"use client";

import { useState } from "react";
import { Layers, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { saveStartup } from "@/actions/server";
import { BEDROCK_SOFTWARE, JAVA_SOFTWARE, SOFTWARE_INFO, isProxy, versionsFor } from "@/lib/minecraft";
import { describeVersionChange } from "@/lib/version-catalog-core";
import { VersionPicker } from "@/components/version-picker";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import type { Software } from "@prisma/client";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

export function VersionsTool({ server }: { server: CtrlServer }) {
  const { t, lang } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [software, setSoftware] = useState(server.software as Software);
  const [version, setVersion] = useState(server.version);
  const proxy = isProxy(server.software);
  // a proxy and a game server are different products: the switcher only offers software of the same kind
  const list = (server.edition === "JAVA" ? JAVA_SOFTWARE : BEDROCK_SOFTWARE).filter((sw) => isProxy(sw) === proxy);
  const bedrock = server.edition === "BEDROCK";
  const change = describeVersionChange(server.version, version, software);
  const changed = software !== server.software || version !== server.version;
  return (
    <div>
      <ToolHeader icon={<Layers className="h-5 w-5" />} title={t("panel.tool.versions")}>
        {proxy ? t("panel.tools.ver.subProxy") : t("panel.tools.ver.sub")}
      </ToolHeader>
      <PanelCard className="space-y-5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {list.map((sw) => (
            <button
              key={sw}
              onClick={() => {
                setSoftware(sw);
                if (!versionsFor(sw).includes(version)) setVersion(versionsFor(sw)[0]);
              }}
              className={cn("rounded-xl border p-3 text-start transition", software === sw ? "border-accent-primary/50 bg-bg-elevated" : "border-border-subtle hover:bg-bg-elevated")}
            >
              <div className="font-semibold text-text-primary">{SOFTWARE_INFO[sw].label}</div>
              <div className="text-xs text-text-secondary">{t(`panel.tools.ver.sw.${sw}.d`)}</div>
            </button>
          ))}
        </div>
        {proxy && software === "BUNGEECORD" ? (
          <p className="text-sm text-text-secondary">{t("panel.tools.ver.bungeeNote")}</p>
        ) : proxy ? (
          <div className="space-y-2">
            <p className="text-sm text-text-secondary">{t("panel.tools.ver.velocityNote")}</p>
            <VersionPicker software={software} value={version} onChange={setVersion} label={t("panel.tools.ver.velocityLabel")} lang={lang} currentVersion={software === server.software ? server.version : undefined} />
          </div>
        ) : bedrock ? (
          <label className="block max-w-xs">
            <span className="label">{t("panel.tools.ver.mcLabel")}</span>
            <select dir="ltr" className="input" value={version} onChange={(e) => setVersion(e.target.value)}>
              {versionsFor(software).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ) : (
          <VersionPicker software={software} value={version} onChange={setVersion} label={t("panel.tools.ver.mcLabel")} lang={lang} currentVersion={software === server.software ? server.version : undefined} />
        )}
        {change.message && (
          <p className="rounded-xl border border-status-pending/30 bg-status-pending/10 px-3 py-2 text-sm text-status-pending" data-testid="version-change-warning">{change.code ? t(`panel.tools.ver.change.${change.code}`, change.vars) : change.message}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-primary"
            disabled={!changed || pending}
            onClick={async () =>
              (await confirm({ title: t("panel.tools.ver.switchTitle", { name: SOFTWARE_INFO[software].label, version }), body: change.message ? `${change.code ? t(`panel.tools.ver.change.${change.code}`, change.vars) : change.message} ${t("panel.tools.ver.appliedNext")}` : t("panel.tools.ver.appliedKept"), confirmLabel: t("panel.tools.ver.apply"), danger: false })) &&
              run(() => saveStartup(server.id, { jvmPreset: server.jvmPreset, customJvmArgs: server.customJvmArgs ?? "", software, version }))
            }
          >
            <Save className="h-4 w-4" /> {t("panel.tools.ver.apply")}
          </button>
          <span className="text-sm text-text-secondary">
            {t("panel.tools.ver.current")} <span dir="ltr" className="text-text-primary">{SOFTWARE_INFO[server.software as Software]?.label} {server.version}</span>
          </span>
        </div>
      </PanelCard>
    </div>
  );
}

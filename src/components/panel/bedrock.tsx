"use client";

import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { Smartphone, Gamepad2, CheckCircle2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton } from "@/components/ui/primitives";
import { HelpTip } from "@/components/ui/help-tip";
import { setBedrock } from "@/actions/tools";
import { useT } from "@/components/i18n-provider";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

export function BedrockTool({ server, canEdit }: { server: CtrlServer; canEdit: boolean }) {
  const { t, rich } = useT();
  const { pending } = useAction();
  const supported = server.edition === "JAVA" && ["PAPER", "PURPUR", "FABRIC", "VELOCITY"].includes(server.software);
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Smartphone className="h-5 w-5" />} title={t("panel.tool.bedrock")}>
        {rich("panel.tools.bedrock.sub")}
      </ToolHeader>
      <PanelCard className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-text-primary">{t("panel.tools.bedrock.title")} <HelpTip label={t("panel.tools.bedrock.helpLabel")}>{t("panel.tools.bedrock.help")}</HelpTip></div>
            <div className="text-sm text-text-secondary">{server.bedrockEnabled ? t("panel.tools.bedrock.on") : t("panel.tools.bedrock.off")}</div>
          </div>
          <OptimisticToggle checked={server.bedrockEnabled} ariaLabel={t("panel.tools.bedrock.aria")} disabled={!canEdit || !supported || pending} action={(v) => setBedrock(server.id, v)} />
        </div>
        {!supported && (
          <p className="rounded-xl bg-status-pending/10 px-3 py-2 text-sm text-status-pending">
            {server.edition === "BEDROCK" ? t("panel.tools.bedrock.isBedrock") : t("panel.tools.bedrock.needsSoftware")}
          </p>
        )}
        {server.bedrockEnabled && server.numericIp && (
          <div className="rounded-xl border border-accent-primary/30 bg-accent-muted p-4">
            <div className="mb-2 flex items-center gap-2 font-semibold text-accent-fg"><CheckCircle2 className="h-4 w-4" /> {t("panel.tools.bedrock.howTitle")}</div>
            <ol className="list-decimal space-y-1 ps-5 text-sm text-text-secondary">
              <li>{rich("panel.tools.bedrock.step1")}</li>
              <li>
                {t("panel.tools.bedrock.step2")} <CopyButton className="font-mono" value={server.numericIp} /> <span className="text-xs text-text-secondary">{t("panel.tools.bedrock.step2Note")}</span>
              </li>
              <li>
                {t("panel.tools.bedrock.step3")} <CopyButton className="font-mono" value={String(server.bedrockPort ?? server.port ?? 19132)} />
              </li>
            </ol>
            {server.provisioner === "PTERODACTYL" && <p className="mt-2 text-xs text-status-pending">{t("panel.tools.bedrock.remote")}</p>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: <Smartphone className="h-5 w-5" />, t: t("panel.tools.bedrock.c1"), d: t("panel.tools.bedrock.c1d") },
            { icon: <Gamepad2 className="h-5 w-5" />, t: t("panel.tools.bedrock.c2"), d: t("panel.tools.bedrock.c2d") },
            { icon: <CheckCircle2 className="h-5 w-5" />, t: t("panel.tools.bedrock.c3"), d: t("panel.tools.bedrock.c3d") },
          ].map((x) => (
            <div key={x.t} className="rounded-xl border border-border-subtle p-3 text-sm">
              <div className="mb-1 text-accent-fg">{x.icon}</div>
              <div className="font-semibold text-text-primary">{x.t}</div>
              <div className="text-xs text-text-secondary">{x.d}</div>
            </div>
          ))}
        </div>
      </PanelCard>
    </div>
  );
}

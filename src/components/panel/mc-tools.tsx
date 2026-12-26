"use client";

import { Calculator } from "lucide-react";
import { CoordsCard } from "./coords-card";
import { PlayerLookupCard } from "./player-lookup-card";
import { SmartRestartCard } from "./smart-restart-card";
import { GameRulesCard } from "./gamerules-card";
import { useT } from "@/components/i18n-provider";
import { PanelCard, ToolHeader } from "./tool-header";

/** Minecraft Tools: portal calculator, player lookup (Java), a restart that warns players first and the grouped game rules (Java). */
export function MinecraftToolsTool({ serverId, bedrock, proxy, version, running, canLookup, canRestart, canConsole }: { serverId: string; bedrock: boolean; proxy: boolean; version: string; running: boolean; canLookup: boolean; canRestart: boolean; canConsole: boolean }) {
  const { t } = useT();
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Calculator className="h-5 w-5" />} title={t("panel.tool.mctools")}>{t("panel.tools.mc.sub")}</ToolHeader>
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <CoordsCard />
        {canRestart && <SmartRestartCard serverId={serverId} running={running} />}
        {canLookup && !bedrock && <PlayerLookupCard serverId={serverId} />}
        {canLookup && bedrock && (
          <PanelCard className="space-y-1">
            <h3 className="font-semibold text-text-primary">{t("panel.tools.lk.title")}</h3>
            <p className="text-sm text-text-secondary">{t("panel.tools.mc.bedrockNote")}</p>
          </PanelCard>
        )}
        <GameRulesCard serverId={serverId} version={version} bedrock={bedrock} proxy={proxy} running={running} canConsole={canConsole} canView={canLookup} />
      </div>
    </div>
  );
}

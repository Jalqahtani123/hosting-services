"use client";

import { Calculator } from "lucide-react";
import { CoordsCard } from "./coords-card";
import { PlayerLookupCard } from "./player-lookup-card";
import { SmartRestartCard } from "./smart-restart-card";
import { PanelCard, ToolHeader } from "./tool-header";

/** Minecraft Tools: portal calculator, player lookup (Java) and a restart that warns players first. */
export function MinecraftToolsTool({ serverId, bedrock, running, canLookup, canRestart }: { serverId: string; bedrock: boolean; running: boolean; canLookup: boolean; canRestart: boolean }) {
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Calculator className="h-5 w-5" />} title="Minecraft Tools">Small helpers for running your server: convert portal coordinates, look up a player, and restart without surprising anyone.</ToolHeader>
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <CoordsCard />
        {canRestart && <SmartRestartCard serverId={serverId} running={running} />}
        {canLookup && !bedrock && <PlayerLookupCard serverId={serverId} />}
        {canLookup && bedrock && (
          <PanelCard className="space-y-1">
            <h3 className="font-semibold text-text-primary">Player lookup</h3>
            <p className="text-sm text-text-secondary">Lookup is for Java accounts. Bedrock players are identified by their Xbox gamertag.</p>
          </PanelCard>
        )}
      </div>
    </div>
  );
}

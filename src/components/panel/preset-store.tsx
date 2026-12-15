"use client";

import { Coffee, Package, Store } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { applyPreset } from "@/actions/files-extra";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { PanelCard, ToolHeader } from "./tool-header";

export type StorePresetLite = { id: string; name: string; icon: string; description: string | null; software: string; version: string; javaVersion: number | null; recommendedRamGb: number; itemCount: number; edition: string };

export function PresetStoreTool({ serverId, presets, edition, ramGb, running, currentPresetId }: { serverId: string; presets: StorePresetLite[]; edition: string; ramGb: number; running: boolean; currentPresetId: string | null }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const list = presets.filter((p) => p.edition === edition);
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Store className="h-5 w-5" />} title="Preset Store">
        Turn your server into a ready-to-play setup in one click — the right software, Minecraft version, Java runtime, settings and plugins. We take a backup first, and
        your world is kept.
      </ToolHeader>
      {running && <p className="rounded-xl bg-amber-500/10 px-4 py-2 text-sm text-amber-300">Stop the server before installing a preset.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {list.map((p) => (
          <PanelCard key={p.id} className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <span className="text-4xl">{p.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-white">{p.name}</div>
                <div className="text-sm text-slate-400">{p.description}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span className="badge bg-white/10 text-slate-200">{SOFTWARE_INFO[p.software as keyof typeof SOFTWARE_INFO]?.label} {p.version}</span>
              <span className="badge bg-white/10 text-slate-200"><Coffee className="h-3 w-3" /> Java {p.javaVersion ?? "auto"}</span>
              {p.itemCount > 0 && <span className="badge bg-indigo-500/15 text-indigo-300"><Package className="h-3 w-3" /> {p.itemCount} add-ons</span>}
              <span className={`badge ${ramGb >= p.recommendedRamGb ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>{p.recommendedRamGb} GB+ recommended</span>
            </div>
            <button
              className="btn-primary mt-auto"
              disabled={pending || running || currentPresetId === p.id}
              onClick={async () => (await confirm({ title: `Install ${p.name}?`, body: `A backup is taken first; software becomes ${SOFTWARE_INFO[p.software as keyof typeof SOFTWARE_INFO]?.label} ${p.version}.`, confirmLabel: "Install preset", danger: false })) && run(() => applyPreset(serverId, p.id))}
            >
              {currentPresetId === p.id ? "Installed" : "Install preset"}
            </button>
          </PanelCard>
        ))}
        {!list.length && <p className="text-sm text-slate-400">No presets for this edition yet.</p>}
      </div>
    </div>
  );
}

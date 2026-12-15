"use client";

import { useState } from "react";
import { Layers, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { saveStartup } from "@/actions/server";
import { BEDROCK_SOFTWARE, JAVA_SOFTWARE, SOFTWARE_INFO, versionsFor } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import type { Software } from "@prisma/client";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

export function VersionsTool({ server }: { server: CtrlServer }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [software, setSoftware] = useState(server.software as Software);
  const [version, setVersion] = useState(server.version);
  const list = server.edition === "JAVA" ? JAVA_SOFTWARE : BEDROCK_SOFTWARE;
  const changed = software !== server.software || version !== server.version;
  return (
    <div>
      <ToolHeader icon={<Layers className="h-5 w-5" />} title="Versions">
        Pick the server software and Minecraft version. Paper is the best choice for most servers; Fabric/Forge are for mods. Your files are kept — but take a
        backup first, because worlds can&apos;t be moved back to an older version.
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
              className={cn("rounded-xl border p-3 text-left transition", software === sw ? "border-indigo-400 bg-indigo-500/15" : "border-white/10 hover:bg-white/5")}
            >
              <div className="font-semibold text-white">{SOFTWARE_INFO[sw].label}</div>
              <div className="text-xs text-slate-400">{SOFTWARE_INFO[sw].description}</div>
            </button>
          ))}
        </div>
        <label className="block max-w-xs">
          <span className="label">Minecraft version</span>
          <select className="input" value={version} onChange={(e) => setVersion(e.target.value)}>
            {versionsFor(software).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-primary"
            disabled={!changed || pending}
            onClick={async () =>
              (await confirm({ title: `Switch to ${SOFTWARE_INFO[software].label} ${version}?`, body: "The change is applied the next time the server starts.", confirmLabel: "Apply version", danger: false })) &&
              run(() => saveStartup(server.id, { jvmPreset: server.jvmPreset, customJvmArgs: server.customJvmArgs ?? "", software, version }))
            }
          >
            <Save className="h-4 w-4" /> Apply version
          </button>
          <span className="text-sm text-slate-400">
            Current: <span className="text-white">{SOFTWARE_INFO[server.software as Software]?.label} {server.version}</span>
          </span>
        </div>
      </PanelCard>
    </div>
  );
}

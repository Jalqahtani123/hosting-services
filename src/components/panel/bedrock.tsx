"use client";

import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { Smartphone, Gamepad2, CheckCircle2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton } from "@/components/ui/primitives";
import { HelpTip } from "@/components/ui/help-tip";
import { setBedrock } from "@/actions/tools";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

export function BedrockTool({ server, canEdit }: { server: CtrlServer; canEdit: boolean }) {
  const { pending } = useAction();
  const supported = server.edition === "JAVA" && ["PAPER", "PURPUR", "FABRIC", "VELOCITY"].includes(server.software);
  return (
    <div className="space-y-5">
      <ToolHeader icon={<Smartphone className="h-5 w-5" />} title="Enable Bedrock / PE">
        Let friends on phones, tablets, Xbox, PlayStation, Switch and Windows (Bedrock Edition) join your Java server. We install <b>GeyserMC</b> (translates
        between the two versions) and <b>Floodgate</b> (lets them join without a Java account).
      </ToolHeader>
      <PanelCard className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-white">Bedrock & mobile players <HelpTip label="What does Bedrock / Geyser do?">Minecraft has two editions: Java (PC) and Bedrock (phones, consoles, Windows 10/11). Turning this on installs Geyser and Floodgate so Bedrock players can join your Java server and play in the same world — they do not need a Java account. Restart after changing it.</HelpTip></div>
            <div className="text-sm text-slate-400">{server.bedrockEnabled ? "Enabled — restart the server after changing this." : "Off — only Java Edition players can join."}</div>
          </div>
          <OptimisticToggle checked={server.bedrockEnabled} disabled={!canEdit || !supported || pending} action={(v) => setBedrock(server.id, v)} />
        </div>
        {!supported && (
          <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
            {server.edition === "BEDROCK" ? "This is already a Bedrock server — phones and consoles can join it directly." : "Bedrock support needs Paper, Purpur, Fabric or Velocity. Change it in Versions first (your world is kept)."}
          </p>
        )}
        {server.bedrockEnabled && server.numericIp && (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <div className="mb-2 flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="h-4 w-4" /> How Bedrock players join</div>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">
              <li>Open Minecraft → <b>Play</b> → <b>Servers</b> → <b>Add Server</b>.</li>
              <li>
                Server address: <CopyButton value={server.numericIp} /> <span className="text-xs text-slate-500">(Bedrock needs the numeric IP — subdomains with SRV records only work for Java)</span>
              </li>
              <li>
                Port: <CopyButton value={String(server.bedrockPort ?? server.port ?? 19132)} />
              </li>
            </ol>
            {server.provisioner === "PTERODACTYL" && <p className="mt-2 text-xs text-amber-300">Remote panel servers also need a UDP allocation on this port — ask support if Bedrock players can&apos;t connect.</p>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: <Smartphone className="h-5 w-5" />, t: "Phones & tablets", d: "Android and iOS" },
            { icon: <Gamepad2 className="h-5 w-5" />, t: "Consoles", d: "Xbox, PlayStation, Switch" },
            { icon: <CheckCircle2 className="h-5 w-5" />, t: "Same world", d: "Everyone plays together" },
          ].map((x) => (
            <div key={x.t} className="rounded-xl border border-white/10 p-3 text-sm">
              <div className="mb-1 text-indigo-300">{x.icon}</div>
              <div className="font-semibold text-white">{x.t}</div>
              <div className="text-xs text-slate-400">{x.d}</div>
            </div>
          ))}
        </div>
      </PanelCard>
    </div>
  );
}

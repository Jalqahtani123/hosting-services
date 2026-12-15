"use client";

import { ChevronRight, Info, Plug, Users, Wrench } from "lucide-react";
import type { Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "../server/types";
import { TOOLS, type ToolId } from "./tools";
import { TOOL_ICONS } from "./icons";
import { ConnectAddresses } from "./connect-card";

const QUICK: ToolId[] = ["files", "plugins", "players", "backups", "properties", "java"];

function Card({ icon, title, right, children }: { icon: React.ReactNode; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-indigo-400/10 bg-[#121530]/80 p-4">
      <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
        <span className="text-indigo-300">{icon}</span> {title}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {children}
    </div>
  );
}

export function RightSidebar({ server, latest, locks, onPick, domainSuffix }: { server: CtrlServer; latest: Telemetry | null; locks: Record<ToolId, string | null>; onPick: (id: ToolId) => void; domainSuffix: string }) {
  const names = latest?.playerNames ?? [];
  const online = latest?.players ?? 0;
  const max = latest?.maxPlayers || 0;
  return (
    <div className="space-y-4">
      <Card icon={<Plug className="h-4 w-4" />} title="Connect">
        <ConnectAddresses server={server} domainSuffix={domainSuffix} withTest />
      </Card>
      <Card icon={<Users className="h-4 w-4" />} title="Players online" right={<span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-xs tabular-nums text-emerald-300" data-testid="players-count">{online}/{max || "-"}</span>}>
        {names.length ? (
          <ul className="space-y-1.5">
            {names.map((n) => (
              <li key={n} className="flex items-center gap-2 text-sm tabular-nums text-slate-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`https://mc-heads.net/avatar/${encodeURIComponent(n)}/24`} alt="" className="h-6 w-6 rounded bg-white/5" loading="lazy" />
                {n}
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-xs tabular-nums text-slate-500">
            {online > 0 ? `${online} player(s) online` : "No players online right now."}
          </div>
        )}
      </Card>
      <Card icon={<Info className="h-4 w-4" />} title="Server info">
        <dl className="space-y-2 text-sm">
          {[
            ["Node", server.nodeName ? `${server.nodeFlag ?? ""} ${server.nodeName}` : server.provisioner === "CRAFTY" ? "Crafty Controller" : server.provisioner === "MANAGED" ? "Hosting node" : "External"],
            ["Memory", `${(server.ramGb * 1024).toLocaleString()} MB`],
            ["Disk", `${(server.storageGb * 1024).toLocaleString()} MB`],
            ["CPU", `${server.cpuCores * 100}%`],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between">
              <dt className="text-slate-400">{k}</dt>
              <dd className="font-mono tabular-nums text-white">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card icon={<Wrench className="h-4 w-4" />} title="Server tools">
        <div className="space-y-1.5">
          {QUICK.map((id) => {
            const t = TOOLS.find((x) => x.id === id)!;
            const Icon = TOOL_ICONS[t.icon];
            const lock = locks[id];
            return (
              <button
                key={id}
                title={lock ?? undefined}
                onClick={() => !lock && onPick(id)}
                className={cn("flex w-full items-center gap-3 rounded-xl border border-white/5 bg-black/20 px-3 py-2.5 text-sm text-slate-200 transition hover:border-indigo-400/40 hover:text-white", lock && "cursor-not-allowed opacity-40")}
              >
                <Icon className="h-4 w-4 text-slate-400" />
                <span className="flex-1 text-left">{t.label}</span>
                <ChevronRight className="h-4 w-4 text-slate-500" />
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
